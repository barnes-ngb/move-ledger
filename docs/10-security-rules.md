# Security Rules

One household, one move, as many members as are packing. The entire authorization model is: are you a member of this move.

Rules changes require a matching test in `tests/rules/`. This is enforced by `AGENTS.md` and is not optional. Security rules are the only place in a client-only architecture where a mistake exposes data.

## Firestore

```javascript
rules_version = '2';

service cloud.firestore {
  match /databases/{database}/documents {

    function signedIn() {
      return request.auth != null;
    }

    function isMember(moveId) {
      return signedIn()
        && request.auth.uid in get(/databases/$(database)/documents/moves/$(moveId)).data.memberUids;
    }

    function unchanged(field) {
      return request.resource.data[field] == resource.data[field];
    }

    // highestIssued is the highest box number a member has ever reserved.
    // Once set it can only stay or rise: a client that lowered it, or removed
    // it, would hand a number that may already be written in marker back
    // into circulation. Absent on the stored document means nothing has been
    // reserved yet, so the first value is free.
    function watermarkNeverFalls() {
      return !('highestIssued' in resource.data)
        || ('highestIssued' in request.resource.data
            && request.resource.data.highestIssued is int
            && request.resource.data.highestIssued >= resource.data.highestIssued);
    }

    match /moves/{moveId} {
      allow get: if isMember(moveId);

      allow list: if signedIn()
        && request.auth.uid in resource.data.memberUids;

      allow create: if signedIn()
        && request.resource.data.memberUids == [request.auth.uid];

      allow update: if isMember(moveId)
        && unchanged('createdAt');

      allow delete: if isMember(moveId);

      match /members/{memberId} {
        allow read: if isMember(moveId);
        allow create, delete: if isMember(moveId);
        // The number watermark may stay or rise, never fall. See
        // docs/02-domain-model.md, Number reservation.
        allow update: if isMember(moveId) && watermarkNeverFalls();
      }

      match /locations/{locationId} {
        allow read, write: if isMember(moveId);
      }

      match /zones/{zoneId} {
        allow read, write: if isMember(moveId);
      }

      match /containers/{containerId} {
        allow read: if isMember(moveId);

        allow create: if isMember(moveId)
          && request.resource.data.moveId == moveId
          && request.resource.data.createdBy == request.auth.uid
          && request.resource.data.sequenceNumber is int;

        allow update: if isMember(moveId)
          && unchanged('sequenceNumber')
          && unchanged('createdAt')
          && unchanged('createdBy')
          && request.resource.data.updatedBy == request.auth.uid;

        allow delete: if isMember(moveId);
      }

      match /photos/{photoId} {
        allow read: if isMember(moveId);
        allow create: if isMember(moveId)
          && request.resource.data.createdBy == request.auth.uid;
        allow update, delete: if isMember(moveId);
      }

      match /activity/{eventId} {
        allow read: if isMember(moveId);
        allow create: if isMember(moveId)
          && request.resource.data.actorId == request.auth.uid;
        allow update, delete: if false;
      }
    }
  }
}
```

Notes on the choices:

- The move document splits `read` into `get` and `list`. They cannot share one condition. `isMember(moveId)` resolves membership with `get()` against `/moves/$(moveId)`, and on a list query `moveId` is a wildcard with nothing bound to it, so that lookup returns null and the rule fails with a null value error before it ever looks at a document. The list condition reads `resource.data.memberUids` instead, which is the candidate document itself and is already loaded. This is not only a correctness fix: even where the `get()` resolves, it bills one extra document read per result, so a 40 move list would cost 80 reads.
- `list` is a filter on candidates, not a filter on the query. A client still has to send `where('memberUids', 'array-contains', uid)`. An unfiltered list of every move is denied the moment it reaches a document the caller does not belong to. `watchMoves` in `src/repositories/moves.ts` sends that filter and the rule asserts the same thing.
- `sequenceNumber` is immutable after creation. A renumbered box would break every physical marker in the house.
- Activity is append-only at the rules level, not just by convention.
- `highestIssued` on a member document is the number watermark, added 2026-09-07 by APPLY-13. It is written in the same batch as every container reservation, so the member document always records the highest number that member has ever been handed, whether or not the container survives. The rule lets it stay or rise and refuses a lower value or its removal, because either would hand a number back into circulation that may already be written in marker. The rule cannot check the watermark against the container in the same batch: rules evaluate each write on its own, so that agreement is the repository's job and `reserveContainer` is the only writer.
- `memberUids` on the move document costs one document read per rule evaluation, cached within a request. The alternative is a `get` against the members subcollection, which costs the same and reads worse.
- Adding a member requires updating `memberUids`, which any existing member can do. With two people that was the correct trust model, and with a helper added for the packing it still is: everyone on the move is somebody the household chose to hand the boxes to.
- Removing a member is the same update in the other direction, added 2026-10-17 by APPLY-15. Their uid leaves `memberUids` and every rule in this file stops matching them at once: the move, every subcollection, and every Storage object under it. No rule changed to make that true; `allow update` on the move already permits any member to rewrite the array as long as `createdAt` stays. The app sends the removal as an `arrayRemove` and an add as an `arrayUnion`, so two phones changing membership from their own copies merge on the server instead of the later write restoring a uid the earlier one took out; the rule sees the merged array either way. Their member document is updated with `removedAt` rather than deleted, and the watermark rule does not stand in the way because the stamp is written as that one field.
- `care/{needId}` is members-only, added 2026-11-06 by ADR-0006. Create and update pin `moveId` and `updatedBy` to the caller, the same shape as a container's `updatedBy`; the document is written whole, so there is no other field to hold still. Required test cases: a member can write, read, and delete; the write must carry the writer's uid and the move id; a stranger and a signed-out request can neither read nor write.
- `plan/{entryId}` is members-only, added 2026-11-29 by ADR-0010. Create and update pin `moveId` and `updatedBy` to the caller, the same as `care`. A mark is a single-field update on `done.<taskId>` that also sets `updatedBy`, so the same pin covers it. The rules do not check who a task is for: `who` is a label, and either member may mark any line. Required test cases: a member writes and reads an entry; a write carrying another uid or another move id is refused; a single-field mark succeeds and is refused under another uid; a stranger and a signed-out request read nothing.
- The rules do not refuse removing the owner, or removing yourself. The app refuses both, in `removalRefusal`. Repeating them here would mean comparing the old and new `memberUids` against the members subcollection inside a rule, which is two extra reads on every move update to guard against a member of the household writing a client of their own. That is outside this file's threat model, which is people who are not on the move. Recorded so nobody reads the absence as an oversight.

## Cloud Storage

```javascript
rules_version = '2';

service firebase.storage {
  match /b/{bucket}/o {
    match /moves/{moveId}/{containerId}/{fileName} {
      allow read: if request.auth != null
        && firestore.exists(/databases/(default)/documents/moves/$(moveId))
        && request.auth.uid in firestore.get(/databases/(default)/documents/moves/$(moveId)).data.memberUids;

      allow create, update: if request.auth != null
        && request.auth.uid in firestore.get(/databases/(default)/documents/moves/$(moveId)).data.memberUids
        && request.resource.size < 2 * 1024 * 1024
        && request.resource.contentType.matches('image/.*');

      allow delete: if request.auth != null
        && request.auth.uid in firestore.get(/databases/(default)/documents/moves/$(moveId)).data.memberUids;
    }
  }
}
```

The 2 MB ceiling is ten times the expected resized size. If an upload hits it, client-side resize failed and that should surface as an error rather than a slow expensive upload.

### The write rule was split on 2026-08-15, because it denied every delete

This was a live defect, not a tidy-up. Until this change the three operations shared one `allow write`:

```javascript
allow write: if request.auth != null
  && request.auth.uid in firestore.get(...).data.memberUids
  && request.resource.size < 2 * 1024 * 1024
  && request.resource.contentType.matches('image/.*');
```

A delete carries no `request.resource`. There is no incoming object, so there is no size and no content type to check. The last two conditions dereference a null and the rule evaluation errors, which Storage answers as a denial. So every delete of a photo object was rejected, on every attempt, with full signal, from the day `storage.rules` was written in APPLY-02.

Nothing noticed for two weeks because nothing in the app deleted a photo. The rule was only ever exercised by uploads, which is exactly the shape of defect a rules suite is supposed to catch and this one could not: there was no delete to test, so the missing case looked like coverage. The APPLY-09 plan then asserted from the outside that "Storage `write` covers delete", which is true of the operation list and false of the condition, and the delete path was built on top of it. Found in review on pull request 18 and fixed here.

`create` and `update` keep the ceiling and the content type, which are checks on bytes arriving. `delete` keeps membership only, which is the whole authorization model for everything else in this file.

The general lesson, worth more than the fix: a condition that reads `request.resource` belongs only on operations that carry one. Grouping delete with the write operations is the trap, and `write` is the alias that sets it.

## Required tests

`tests/rules/` must cover:

1. A signed-out request is denied everywhere.
2. A signed-in non-member is denied read on a move and all subcollections.
3. A member can read and write containers.
4. A member cannot change `sequenceNumber` on an existing container.
5. A member cannot change `createdBy`.
6. Nobody can update or delete an activity event.
7. Creating a move with a `memberUids` array that omits the creator is denied.
8. A Storage write above 2 MB is denied.
9. A Storage write with a non-image content type is denied.
10. The `array-contains` list query on `moves` succeeds against an empty collection, returns the caller's own move, and returns nothing for a caller who belongs to no move.
11. An unfiltered list of every move is denied.
12. A member can delete a photo object in their move. A signed-in non-member cannot. A signed-out request cannot.
13. A member can set `highestIssued` on a member document and raise it. A member cannot lower it or remove it. A non-member cannot write it. The reservation batch, one container create plus one member update, commits for a member and fails as a whole for a non-member.

14. A member can update `memberUids` with `arrayRemove` to remove another member's uid, alone or in the batch `removeMember` sends with the stamp and the activity event; a batch from a uid already removed fails as a whole. The add batch `addMemberToMove` sends, an `arrayUnion` plus the new member record, commits as a whole and fails as a whole the same way. Once removed, that uid can no longer read the move, list it, read or create anything under it, or put itself back, and the remaining member can still stamp `removedAt` on the removed member's document. A removal and an add from two members both land. The `member_removed` activity event can be written by the member who removed them.

Cases 10 and 11 are list queries. A rules suite built only from `getDoc` never evaluates the `list` path, which is how the null value error on the move rule reached a deployed build.

Case 13 was added 2026-09-07 with the watermark. The batch case is there because the app never writes a reservation as two requests, and a suite that only tests the member update on its own would pass with a rule that refused the batch.

Case 14 was added 2026-10-17 with member removal. It needed no rule change, and the case is there to prove it: the first time anyone is taken off a move is not the time to find out the array update is refused or that the removed uid can still read.

Case 12 is the delete path, added 2026-08-15 with the rule split above. A suite that only uploads never evaluates a delete, which is how a rule that denied every one of them survived two weeks of passing tests. Cases 8 and 9 stay on `create`, so the split has to keep both halves honest: deletes allowed, oversized and non-image uploads still refused.

Run with the emulator:

```powershell
firebase emulators:exec --only firestore,storage "npm run test:rules"
```
