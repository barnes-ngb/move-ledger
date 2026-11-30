# Domain Model

All types below are the source of truth for the Zod schemas in `src/domain/schemas`. If a type here and a schema there disagree, the schema is wrong.

Naming: code uses `Zone` and `Container`. User-facing strings use Room and Box. See `docs/09-glossary.md`.

## Firestore layout

Everything nests under a move. This makes security rules a single membership check.

```text
moves/{moveId}
moves/{moveId}/members/{memberId}
moves/{moveId}/locations/{locationId}
moves/{moveId}/zones/{zoneId}
moves/{moveId}/containers/{containerId}
moves/{moveId}/photos/{photoId}
moves/{moveId}/activity/{eventId}
moves/{moveId}/care/{needId}
moves/{moveId}/plan/{entryId}
```

Photos are a move-level collection rather than a subcollection of container so that the pending-upload query does not require a collection group index.

## Move

```ts
interface Move {
  id: string;
  name: string;
  status: "planning" | "packing" | "moving" | "settling" | "complete";
  originLocationId?: string;
  destinationLocationId?: string;
  memberUids: string[];        // denormalized for security rules
  aiEnabled?: boolean;         // absent means nobody has been asked yet
  capacityCuFt?: number;       // usable space in the container, absent means 710
  capacityLb?: number;         // contents weight limit, absent means 4,200
  createdAt: string;           // ISO 8601 UTC
  updatedAt: string;
}
```

`memberUids` exists only so rules can authorize without a second document read per operation. It is written by the same code that writes a member document. Nothing else writes it. `updateMove` takes a named set of fields that leaves it out and refuses it at runtime too, because until 2026-10-17 it wrote the whole move back: a contents list toggle queued offline replayed this phone's old copy of the array after a member had been added or removed, which locked a helper out or let a removed one back in. See APPLY-17.

`capacityCuFt` and `capacityLb` are what the Space and weight screen totals against. Absent means the 16 ft PODS figures, 710 cu ft usable and 4,200 lb, confirmed with PODS on 2026-11-14. The defaults are applied when the totals are worked out in `src/domain/space.ts` and are never written on read, so a move that has never had its capacity edited stays without the fields. A second container is the reason the numbers are editable. Added 2026-11-14 in APPLY-19, ADR-0007.

## MoveMember

```ts
interface MoveMember {
  id: string;
  moveId: string;
  uid: string;                 // Firebase Auth uid
  displayName: string;
  role: "owner" | "member";
  numberRangeStart: number;
  numberRangeEnd: number;
  highestIssued?: number;      // number watermark, absent means 0. See Number reservation.
  removedAt?: string;          // ISO timestamp, set when the member is taken off the move
}
```

Number ranges are assigned once, when the member is added, and are not dynamic. The first member gets 1 to 499. Every member after that gets the next whole block of 500 above the highest `numberRangeEnd` any member has ever held: 500 to 999, then 1000 to 1499, and so on. `nextMemberRange` in `src/domain/numbers.ts` computes it and the Members screen shows it before anyone is added. `addMember` still refuses an overlapping range, so the assignment and the guard are two separate checks on the same rule. Both read this phone's copy of the members, so two members adding two different people at the same moment, from copies that have not seen each other's add, would both pick the same block. Nothing on the server stops that without a transaction. Adding a member is a setup step done with wifi rather than packing, so it is the one write in the app that waits for signal: the Members screen refuses to add anyone unless the move was last heard from the server, not only the browser saying it is online, which it does behind a captive portal, and refuses while the move holds a change the server has not seen. The rule of use, one person adds members, covers the window that leaves. Recorded in `plans/STATUS.md`.

`removedAt` marks a member who has been taken off the move. Added 2026-10-17 by APPLY-15, for a helper who packs for a few weeks and should not keep access afterward. Removing a member is three writes in one batch, so they land together or not at all: their uid leaves `Move.memberUids` as an `arrayRemove`, which is what actually ends their access; `removedAt` is stamped on this record as a single-field update; and a `member_removed` activity event records who removed them and when. Adding a member writes its uid as an `arrayUnion`, in one batch with the new member record so neither lands without the other, for the same reason the removal uses `arrayRemove`: two phones each sending the whole array they last saw would let the later write put back a uid the earlier one took out. **The record is never deleted.** It carries the range and the watermark, and the range assignment reads every member record, removed ones included, so a removed member's range is retired for the life of the move rather than freed. Deleting the record would let the next member be given numbers that are already written in marker on boxes still in the move, which is the collision APPLY-13 closed. Their containers keep `ownerMemberId` and stay where they are. The owner cannot be removed and nobody can remove themselves; `removalRefusal` in `src/domain/members.ts` holds both refusals.

`highestIssued` is the highest `sequenceNumber` this member has ever been handed. It is written in the same batch as the container that took the number, so it cannot lag behind the containers collection on the server, and the rules refuse any write that lowers or removes it.

## Location

```ts
interface Location {
  id: string;
  moveId: string;
  name: string;
  type: "home" | "storage" | "truck" | "vehicle" | "staging" | "other";
}
```

Truck as a location is what makes load and unload meaningful on move day.

## Zone

A room or area inside a location.

```ts
interface Zone {
  id: string;
  moveId: string;
  locationId: string;
  name: string;                // "Kitchen"
  shortCode: string;           // "KIT"
  colorName: string;           // "BLUE", written on the box
  colorValue: string;          // "#1E5FBF", screen only
  sortOrder: number;
}
```

`colorName` is what the user writes with a marker. It must be a single word that reads clearly in handwriting. `colorValue` never appears on a physical box.

## Container

```ts
type ContainerStatus =
  | "filling"
  | "packed"
  | "staged"
  | "loaded"
  | "unloaded"
  | "opened"
  | "emptied";

type UnpackPriority =
  | "immediate"
  | "first_night"
  | "first_week"
  | "normal"
  | "storage";

interface ContainerFlags {
  fragile: boolean;
  heavy: boolean;
  keepUpright: boolean;
  doNotStack: boolean;
  containsLiquids: boolean;
  temperatureSensitive: boolean;
  highValue: boolean;
  importantDocuments: boolean;
}

interface ConditionReport {
  reportedAt: string;
  reportedBy: string;
  note?: string;
  photoIds: string[];
}

interface Container {
  id: string;
  moveId: string;

  sequenceNumber: number;      // unique per move
  displayCode: string;         // "042", or "1042" past 999, derived from sequenceNumber

  type: "box" | "plastic_bin" | "furniture" | "appliance" | "bundle" | "other";

  title?: string;
  notes?: string;
  contentsSummary?: string;    // human-confirmed; contentsItems joined with ", "
  contentsItems?: string[];    // human-confirmed, one item each
  contentsCategories?: string[]; // accepted with the items, removed with them
  aiSummary?: string;          // never promoted without confirmation; aiItems joined with ", "
  aiItems?: string[];          // the suggestion, one item each
  aiCategories?: string[];     // returned beside aiSummary, a suggestion until accepted

  ownerMemberId: string;

  originZoneId?: string;
  currentLocationId?: string;
  currentZoneId?: string;
  destinationZoneId?: string;

  status: ContainerStatus;
  unpackPriority: UnpackPriority;
  flags: ContainerFlags;

  conditions: {
    missing?: ConditionReport;
    damaged?: ConditionReport;
  };

  size?: "bin_large" | "bin_medium" | "box_large" | "box_medium" | "box_small" | "other";
  volumeCuFt?: number;         // typed by a person, read only when size is "other"
  weightLb?: number;           // typed by a person, over 0, at most 500, one decimal
  weightEstimated?: boolean;   // the weight is a guess, not a scale reading. ADR-0008
  undecided?: boolean;         // "Not sure it's going". ADR-0008
  dimensionsIn?: { width: number; depth: number; height: number };  // inches, up to 240 each. ADR-0009

  labelConfirmedAt?: string;
  voidedAt?: string;           // withdrawn without freeing the number, see below
  voidedBy?: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  searchText: string;          // lowercased concatenation, see below
}
```

### Status transitions

```text
filling -> packed
packed  -> staged | loaded
staged  -> loaded
loaded  -> unloaded
unloaded -> opened
opened  -> emptied
```

Backward transitions are allowed and are recorded as activity events. The transition function lives in `src/domain/status.ts` and is the only place a status changes.

`filling` exists because a box record is written to Firestore the moment its number is reserved, before the photo is taken. Without it, an abandoned box would have to claim a status it never reached.

### Deleting versus voiding

A box goes away in one of two ways, and which one is not a preference.

`nextSequenceNumber` takes the highest number in use and adds one. A gap in the middle of the range is never refilled, but the top of the range is not a gap: remove the highest-numbered box and the next box is handed that number again. If it is already written in marker, two pieces of cardboard carry it, and nothing downstream can tell them apart.

So a number is only free if it was never written down, and `labelConfirmedAt` is exactly that record. `canDelete` in `src/domain/lifecycle.ts` is the one place the rule is stated.

| Box | What happens |
| --- | --- |
| `filling`, no `labelConfirmedAt` | Deleted. The number was never written, so it goes back into circulation. |
| Anything else | Voided. `voidedAt` and `voidedBy` are stamped and the document stays. |

A voided box keeps its place in the collection so `nextSequenceNumber` keeps counting past it. That means it must stay in the subscription: filtering it out in a hook or a repository would hand its number to the next box and reintroduce the collision. Voided boxes are hidden in components only.

Voiding is reversible. Unvoiding removes both stamps, which has to reach Firestore as a field delete rather than an absent key.

### Size and weight

Both optional, both typed by a person. Nothing estimates either from a photo. Added 2026-11-14 in APPLY-19, ADR-0007.

`size` is independent of `type`. A tote is `plastic_bin` by type whatever its size, and changing the size never changes the type. Each named size stands for a fixed volume in `SIZE_VOLUME_CU_FT` in `src/domain/space.ts`: a large tote 5.4 cu ft (a 27 gallon tote, measured at 30 by 20 by 15.5 inches), a medium tote 3.5, a large box 4.5, a medium box 3.0, a small box 1.5. `other` takes its volume from `volumeCuFt`, which is how a piece of furniture tracked as a container gets counted. A box with no size, or `other` with no figure, has no volume and is counted as having no size.

`weightLb` is over 0, at most 500, with at most one decimal place, which is what a bathroom scale reads. Clearing it removes the field rather than storing zero.

`spaceAndWeight` totals every container that is not voided, whatever its status, boxes and furniture together. Its gap counts are split: `noSize` and `notWeighed` count boxes, and `furnitureNoSize` and `furnitureNotWeighed` count pieces, so a line about boxes is never swollen by furniture. Each room row counts boxes in `count` and pieces in `pieces`, and By size leaves furniture out (split 2026-11-17, APPLY-23). It counts every container because the question is what goes in the container and a loaded box is still in it. It reports how many boxes have no size and how many have no weight rather than filling either gap silently. The one estimate it gives fills each unweighed box with the average weight of weighed boxes of the same size, and it gives none at all unless every unweighed box has a named size that somebody has already weighed: a partial estimate would understate the total the capacity decision rests on. The breakdown by room groups on `destinationZoneId`, the same room the box list shows.

Neither field writes an activity event. They are metadata about the box rather than its place in the pipeline, the same as the note.

### Furniture and estimated weight

Added 2026-11-15 in APPLY-20, ADR-0008. A piece of furniture is a container of type `furniture` or `appliance` with size `other`, so it is numbered and counts in every total like a box. `FURNITURE_PRESETS` in `src/domain/furniture.ts` holds typical cu ft and lb for common pieces, written by a person; they fill the fields on Add furniture and stay editable.

`weightEstimated` marks a weight that is a guess. `spaceAndWeight` reports how much of the total is guessed as `estimatedLb`, and a guessed weight never feeds the per-size average that fills in unweighed boxes. Typing a weight on box detail keeps whatever mark the box had; clearing the weight clears the mark.

`undecided` marks a piece the household is not sure is going. It stays in every main total, which is the safe reading for a hard limit, and `spaceAndWeight` reports the pieces so the screen can show the total without them. Removing either mark deletes the field. Neither writes an activity event.

### Dimensions

Added 2026-11-15 in APPLY-21, ADR-0009. `dimensionsIn` is the outside size of a piece, typed from a tape measure or taken from a photo estimate. Writing it sets `volumeCuFt` to width times depth times height over 1,728, to a tenth, and size to `other`. Removing it leaves the cu ft as it was. One record holds at most 400 cu ft, raised from 200 in APPLY-21 so a measured sectional fits; three sides that are each valid but make more than that together are refused before the write. On Add furniture, measured dimensions scale the weight of the picked piece by the ratio of the measured cu ft to the preset's, bounded to half and double, until somebody types a weight. A scaled weight is still stored as a guess.

### searchText

Firestore has no full-text search. For a few hundred boxes, client-side filtering over the local cache is sufficient and costs nothing.

`searchText` is maintained on every write as the lowercased concatenation of `displayCode`, `title`, `notes`, the confirmed items, `contentsCategories`, the suggested items, `aiCategories`, and the destination zone name. The items are read through `contentsItemsOf` and `aiItemsOf` in `src/domain/contents.ts`: the stored list while it joins to exactly the string beside it, otherwise the string split on ", ". That covers a box from before items, and a list an older build left stale when it edited the string it can see. Stored data is never rewritten on read. Items added 2026-10-17 in APPLY-18. Search itself matches word by word against those same fields, with each set of categories reported as the text it travels with. Categories added 2026-10-17 in APPLY-16. Search filters the local collection with `includes()`. Do not add Algolia or a Cloud Function search index.

## ContainerPhoto

```ts
interface ContainerPhoto {
  id: string;
  moveId: string;
  containerId: string;
  type: "contents" | "closed_box" | "label" | "damage" | "other";
  storagePath?: string;        // set once uploaded
  downloadUrl?: string;
  width: number;
  height: number;
  bytes: number;
  uploadState: "pending" | "uploading" | "uploaded" | "failed";
  lastError?: string;
  summaryState?: "none" | "queued" | "done" | "skipped" | "failed"; // the contents list call
  summaryError?: string;       // why the last contents list call failed
  summaryRequestedAt?: string; // the client's mark when it asks; the function clears it when it settles
  attempts: number;
  createdAt: string;
  createdBy: string;
}
```

The image bytes themselves are never in Firestore. They live in IndexedDB until upload succeeds, then in Cloud Storage. See `docs/06-photo-upload-queue.md`.

## ActivityEvent

```ts
interface ActivityEvent {
  id: string;
  moveId: string;
  containerId?: string;
  actorId: string;
  type:
    | "container_created"
    | "photo_added"
    | "label_confirmed"
    | "status_changed"
    | "destination_changed"
    | "notes_changed"
    | "condition_reported"
    | "condition_cleared"
    | "summary_generated"
    | "container_voided"
    | "container_unvoided"
    | "container_deleted"
    | "photo_deleted"
    | "title_changed"
    | "member_removed"         // payload: memberId, uid, displayName, the range
    | "plan_changed"           // payload: change, and the entry's id and title and the task's id and text where there is one. See PlanEntry.
    | "care_changed";          // payload: needId, title, change, and the option's id, name, status where there is one. See CareNeed.
  occurredAt: string;
  payload: Record<string, unknown>;
}
```

Activity is append-only. Nothing edits or deletes an event.

## CareNeed

One card on the care team screen: a need the household has to find someone for after the move, and the options found so far. Added 2026-11-06 by ADR-0006. Held under the move because it expires with the move, and because the membership check is the whole access model for it.

```ts
interface CareNeed {
  id: string;
  moveId: string;
  title: string;               // the heading on the card, 1 to 80 chars
  note?: string;               // one line under the title, what this card is for
  order: number;               // display order, lowest first
  providers: CareProvider[];   // at most 12
  updatedAt: string;
  updatedBy: string;           // uid, pinned by the rules
}

interface CareProvider {
  id: string;
  name: string;
  practice?: string;
  phone?: string;
  address?: string;
  why?: string;                // the line the reviewer reads
  status: "not_called" | "called" | "booked" | "passed";
  lean?: boolean;              // at most one per need; the domain keeps it so
  note?: string;               // free text, such as a booked date
}
```

The card is written whole on every change, in one batch with a `care_changed` activity event whose payload names the change (`card_added`, `card_edited`, `card_removed`, `option_added`, `option_edited`, `option_removed`, `status_changed`, `lean_changed`, `imported`) and, where there is one, the option's id, name and status. Optional fields are absent rather than undefined, because Firestore refuses an explicit undefined. Two phones editing one card offline resolve last-write-wins, which ADR-0002 accepted for the move. Nothing about a provider is ever committed to this repository; the list is entered in the app, or pasted into it in the import shape in `src/domain/care.ts`.

## PlanEntry

One entry on the plan screen: a day before the move with its tasks, or a standing list such as what stays out of the boxes. Added 2026-11-29 by ADR-0010. Held under the move because it expires with the move.

```ts
interface PlanEntry {
  id: string;                  // a day's id is its date; a list's id is given. Letters, digits, _ and - only
  moveId: string;
  kind: "day" | "list";
  date?: string;               // YYYY-MM-DD, local. On a day, never on a list
  title: string;               // 1 to 80 chars
  note?: string;
  order: number;               // display order among lists; days sort by date
  lunch?: string;
  dinner?: string;
  stopAt?: string;             // when the day's work stops, as a person wrote it
  checkpoint?: { question: string; ifBehind: string };
  tasks: PlanTask[];           // at most 40, ids unique within the entry
  lowDay?: boolean;            // the day is switched to its low-energy version
  done: Record<string, { by: string; at: string }>;  // marks, keyed by task id
  updatedAt: string;
  updatedBy: string;           // uid, pinned by the rules
}

interface PlanTask {
  id: string;                  // letters, digits, _ and - only: it is a field path under `done`
  who: string;                 // a label the household writes, not a member reference
  tier: "must" | "more" | "low";
  text: string;
  time?: string;               // a fixed clock time; shown on a low-energy day too
}
```

A mark is written as a single-field update on `done.<taskId>`, and removed with a field delete, so two phones marking different lines of one day both land. The low-energy switch is written the same way. Adding a task is an `arrayUnion` on `tasks` and removing one is an `arrayRemove` with a field delete of its mark, for the same reason. Only the paste-import writes entries whole. Every write logs a `plan_changed` activity event in the same batch, with `payload.change` one of `imported`, `task_checked`, `task_unchecked`, `task_added`, `task_removed`, `low_day_on`, `low_day_off`.

A full day shows `must` and `more`. A low-energy day shows `low` and any task with a `time`. Pasting an entry that is already stored replaces it and keeps the marks of tasks whose ids survive.

## Identity rules

- Every entity uses a Firestore auto-ID, except a `PlanEntry`, whose id is its date or a given list id so that a pasted plan lands on the same documents.
- `sequenceNumber` is unique within a move and is drawn from the creating member's assigned range.
- `displayCode` is `sequenceNumber` zero-padded to three digits, and wider when the number is. A third member numbers from 1000, so four-digit codes exist as of APPLY-15: `toDisplayCode(1000)` is `"1000"`, the schema accepts three digits or more, and the Find keypad's `MAX_DIGITS` is four.
- A zone name, color, or short code may change without affecting container identity.
- A deleted number is never reused.

## Number reservation

No counter document and no transaction. Each member owns a disjoint range. To get the next number, take the highest `sequenceNumber` within the current member's range across every container the local cache holds, voided ones included, and the member's own `highestIssued`, and add one. This works offline because the cache holds every container the member has created.

The watermark exists because the containers list is not always complete when a number is needed. Amended 2026-09-07 after production issued box number 1 twice in one move: the app had reloaded on the Add box screen, the screen reserved before the containers listener had delivered anything, and an empty list yields the bottom of the range. `highestIssued` is one more number in the list `nextSequenceNumber` reads, so a member document alone is enough to keep counting from the right place. The container and the watermark go to Firestore in one `writeBatch`. A batch queues offline exactly like a single write, and it is never two writes, because a crash between them would be the hole the watermark closes.

The screen also waits for the first containers snapshot before it reserves. The watermark is the guard that holds when that wait is not enough, and the wait is what keeps the watermark from being the only guard.

### What reservation cannot survive

Offline reservation is safe for one member on **one active device**. Two devices signed in as the same member can each be handed the same number while both are offline: neither can see the other's containers or the other's watermark until they reconnect. The watermark narrows that to the offline window rather than eliminating it; once either device syncs, the other's next reservation counts past it. There is no server-side check that could close this without a transaction, and a transaction needs a signal, which is the thing the app is designed not to require.

So each person packs from one phone. That is a rule of use, recorded in `plans/STATUS.md` and `decisions/0005-google-sign-in-two-accounts.md`, not a bug to fix.

### Four-digit numbers

A third member numbers from 1000, so four-digit box numbers exist as of APPLY-15. Checked 2026-10-17 for anything that assumed three:

- `toDisplayCode` pads to three and widens past it, and has a test for 1042. The container schema accepts `^\d{3,}$`.
- The Find keypad's `MAX_DIGITS` was already four. It is now derived from `MAX_BOX_NUMBER` (9999) in `src/domain/numbers.ts`, and `nextMemberRange` refuses a range that would pass it, so the twentieth range, 9500 to 9999, is the last one issued and the Members screen says so instead of creating boxes nobody can type into Find. Found in review on pull request 25.
- The box list and the CSV export sort on `sequenceNumber`, a number, never on `displayCode`, so 1000 sorts after 999 rather than between 100 and 101. Search ranks ties the same way.
- The label instruction prints `displayCode` as it is, so a four-digit box reads `1000  BLUE`.
- Text search matches a number as a prefix of `sequenceNumber` or a substring of `displayCode`, which needs no width.

One behavior had to change, and it is on Find rather than in the data. Find lists at most twelve rows, and once 1000 to 1499 are in use a short number is also the prefix of four-digit ones: typing 12 matches 12, 120 to 129, and 1200 to 1299. They used to come in whatever order the listener delivered them, so box 12 could be off the end. `findByNumber` now puts the exact match first and the rest ascending by number, fixed in APPLY-15 alongside the change that made four-digit numbers exist.
