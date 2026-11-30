Read AGENTS.md, docs/09-glossary.md, decisions/0006-care-page.md and
decisions/0010-plan-page.md first.

=== WHY ===

Two weeks before the container is loaded. The owner asked for a page on Move
Ledger "like the Texas one day plan" that he can send to Shelly to check off
and move through, with different scenarios and a meal for each day, because
both of them have ADHD and need the next thing decided for them. Asked how
checkoffs should work, he chose shared between both phones. Asked what the
scenarios are, he chose both: a low-energy version of each day, and catch-up
rules at checkpoints. He approved ADR-0010.

=== 1. Domain ===

planEntrySchema, planTaskSchema, planMarkSchema, planTierSchema in
src/domain/schemas. An entry is kind day (id is its date) or list. Tasks carry
who (a label), tier must|more|low, text, optional time. done is a map of task
id to {by, at}. Task and entry ids are field-path safe.

src/domain/plan.ts: localDate, planDays, planLists, pickToday, dayLabel,
planPeople, visibleTasks, isDone, planProgress, addTask, removeTask,
parsePlanImport (keeps marks and lowDay of an entry pasted again),
planToText.

Activity type plan_changed; payload.change is imported, task_checked,
task_unchecked, task_added, task_removed, low_day_on, low_day_off.

=== 2. Repository and rules ===

src/repositories/plan.ts: watchPlan, savePlanEntries (whole entries, one
batch, one event), setTaskDone (update of done.<taskId> with deleteField to
unmark), setLowDay. firestore.rules: plan/{entryId}, members only, moveId and
updatedBy pinned on create and update. Rules cases added beside the care
team's, including the single-field mark.

=== 3. Screen ===

src/ui/plan/Plan.tsx, reached from the overview by "See today's plan" and by
a link ending in ?plan. Day tabs, Lists tab, whose-tasks filter, Switch to a
low-energy day, Fixed times / Must / If there is energy, meals and stop time,
checkpoint, Add a task, Remove tasks, Copy as text, Paste a plan.

=== 4. Docs ===

ADR-0010. Docs 02, 04, 09, 10 amended. The plan's content is not in the
repository; it is pasted into the app.
