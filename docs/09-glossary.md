# Glossary

Naming drift between the domain model and the interface is the most likely failure in this repository. This file is the arbiter.

## The split

| Concept | Code identifier | User-facing word |
|---|---|---|
| Tracked physical object | `Container` | Box |
| Room or area in a location | `Zone` | Room |
| Building, truck, storage unit | `Location` | Place |
| Move-scoped number | `sequenceNumber` | box number |
| Zero-padded number | `displayCode` | the number on the box |
| Person on the move | `MoveMember` | member |

Rule: code never uses the user-facing word. Interface strings never use the code word. A variable named `room` is a bug. A button reading "Add container" is a bug.

Why the split exists: most containers are boxes, but furniture and appliances are tracked in the same collection. Most zones are rooms, but a truck has zones too. The domain needs the general word and the user needs the specific one.

## Terms

**Condition.** A state that coexists with status. `missing` and `damaged`. A box can be loaded and damaged at once. Not a status value.

**Status.** Position in the pipeline. `filling`, `packed`, `staged`, `loaded`, `unloaded`, `opened`, `emptied`. Exactly one at a time.

**filling.** A box record that exists because its number was reserved but has not been sealed. Not a user-facing word. The interface calls it a draft.

**Label instruction.** The block showing what to write with a marker. Number and color name. Not a printed label.

**colorName.** The single word written on the box, such as BLUE. Handwriting-legible.

**colorValue.** The hex value used on screen. Never appears on a physical box.

**Number range.** The disjoint span of `sequenceNumber` values assigned to one member so two offline phones cannot collide.

**Watermark.** `highestIssued` on a member: the highest box number that member has ever been handed, written in the same batch as the box that took it. It only rises. Not a user-facing word; nothing on screen shows it.

**searchText.** A lowercased concatenation kept on every container for client-side filtering. Not a Firestore index.

**Move Day mode.** The repeat-action interface for loading and unloading. Optimized for one operation performed many times.

**Open-first.** A box with `unpackPriority` of `immediate` or `first_night`.

**Confirmed text.** Text a person typed or explicitly accepted. Distinct from `aiSummary` and `aiItems`, which are a suggestion until accepted. `contentsItems` and `contentsCategories` are confirmed text: they are what `aiItems` and `aiCategories` become when the suggestion is accepted.

**Item.** One line of a contents list, such as "white ceramic vase". `aiItems` holds the suggested ones and `contentsItems` the confirmed ones. A line of text on a box, not a record: it has no id and no history of its own. See doc 07, APPLY-18. The interface does not use the word; it shows the list under "Contents" and asks for "one per line".

**Size.** `size` on a container: what kind of box it is, for counting space. The interface says Large tote, Medium tote, Large box, Medium box, Small box, Other. In code the value is `bin_large` and so on; the interface never shows the code value, and code never says tote. Independent of `type`. See decisions/0007-size-and-weight.md.

**Weight.** `weightLb` on a container, typed in pounds by a person. Shown as "lb". Never estimated by the app.

**Capacity.** `capacityCuFt` and `capacityLb` on the move: how much the container holds. Shown as "cu ft" and "lb". Absent means 710 cu ft and 4,200 lb.

**Space and weight.** The summary screen that totals size and weight against the capacity, by room and by size. Code calls the calculation `spaceAndWeight` in `src/domain/space.ts`. Not "load": that word belongs to the loaded status.

**Weigh boxes.** The repeat screen that steps through every box with no weight, one at a time.

**Piece.** A container of type `furniture` or `appliance`, as the interface calls it. Add furniture adds one. It has a number like a box, written on tape. Code says `isFurniture`. See decisions/0008-furniture-and-estimated-weight.md.

**Guess.** `weightEstimated` on a container: the weight came from the furniture list or was typed as a guess, not read off a scale. The interface says "Weight is a guess" and "lb of that is a guess".

**Not sure it's going.** `undecided` on a container. The interface never says undecided.

**Measurements.** `dimensionsIn` on a piece: width, depth, and height in inches. The interface says Width, Depth, Height and "in".

**Estimate from photo.** The button that asks `estimateFurniture` for a piece's size and weight. Its answer is a suggestion until Use these. Never offered for a box. See decisions/0009-furniture-from-a-photo.md.

**Care team.** The screen listing the doctors and practices the household is choosing for after the move. One card per `CareNeed`; each card holds its `CareProvider` options. On screen a provider is an option, and the household's current pick on a card is the lean. Code never says doctor; the interface never says provider or need. See decisions/0006-care-page.md.

**Plan.** The screen showing the days left before the move, one at a time, and the standing lists beside them. One `PlanEntry` per day or list; each holds its `PlanTask` lines. On screen a task is a task, and on a list it is a line. Never "to-do", "schedule" or "checklist" in the interface. See decisions/0010-plan-page.md.

**Low-energy day.** `lowDay` on a plan entry: the day is showing its smaller version. The interface says "Switch to a low-energy day" and "Show the full day".

**Must. If there is energy. Low-energy version.** The three values of `tier` on a task: `must`, `more`, `low`. The interface never shows the stored value.

**Fixed times.** Tasks that carry a `time`, such as an appointment. Shown first, and shown on a low-energy day too.

**Checkpoint.** A question on a plan day with what to cut when the answer is no.

## Words not to use

- Inventory. This tool tracks boxes, not objects. Using the word invites item-level scope.
- Scan. Nothing is scanned. There is no camera-based identification of a box.
- Tag or label as a noun for a physical object. The physical mark is handwriting.
- Sync as a user-facing verb. The interface says what happened: "Uploading photos", "Offline, changes saved here".
