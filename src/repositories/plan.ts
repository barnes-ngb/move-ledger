import { arrayRemove, arrayUnion, deleteField, doc, writeBatch } from "firebase/firestore";
import { planWithoutUndefined, type PlanChange } from "../domain/plan";
import { activityEventSchema, planEntrySchema, planMarkSchema, planTaskSchema, type PlanEntry, type PlanTask } from "../domain/schemas";
import { db } from "../lib/firebase";
import { moveScoped, newId, nowIso, subscribeValidated, type PendingWrite } from "./shared";

const plan = (moveId: string) => moveScoped(db, moveId, "plan");
const activity = (moveId: string) => moveScoped(db, moveId, "activity");

function event(moveId: string, uid: string, now: string, payload: Record<string, unknown>) {
  return activityEventSchema.parse({ id: newId(), moveId, actorId: uid, type: "plan_changed", occurredAt: now, payload });
}

export function watchPlan(
  moveId: string,
  onData: (entries: PlanEntry[]) => void,
  onError?: (error: unknown) => void
): () => void {
  return subscribeValidated(plan(moveId), planEntrySchema, onData, { onError });
}

/**
 * Writes entries whole, with one activity event, in one batch. Used by the
 * paste-import and by adding or removing a task, where the screen holds the
 * whole entry. The caller passes marks through; `parsePlanImport` keeps the
 * ones whose task survived. See decisions/0010-plan-page.md.
 */
export function savePlanEntries(
  entries: readonly PlanEntry[],
  uid: string,
  detail: { change: PlanChange; taskText?: string }
): PendingWrite<PlanEntry[]> {
  const first = entries[0];
  if (!first) return { value: [], written: Promise.resolve() };
  const now = nowIso();
  const parsed = entries.map((e) => planWithoutUndefined(planEntrySchema.parse({ ...e, updatedAt: now, updatedBy: uid })));
  const batch = writeBatch(db);
  for (const e of parsed) batch.set(doc(plan(e.moveId), e.id), e);
  const logged = event(first.moveId, uid, now, {
    change: detail.change,
    entries: parsed.length,
    ...(parsed.length === 1 ? { entryId: first.id, title: first.title } : {}),
    ...(detail.taskText ? { taskText: detail.taskText } : {}),
  });
  batch.set(doc(activity(first.moveId), logged.id), logged);
  return { value: parsed, written: batch.commit() };
}

/**
 * Marks or unmarks one task. A single-field update on `done.<taskId>`, not a
 * whole-entry write, so two phones checking different lines of the same day
 * offline both land. Task ids are held to field-path-safe characters by the
 * schema, which is what makes the dotted path below sound.
 */
export function setTaskDone(
  entry: Pick<PlanEntry, "id" | "moveId" | "title">,
  task: { id: string; text: string },
  done: boolean,
  uid: string
): Promise<void> {
  const now = nowIso();
  const batch = writeBatch(db);
  batch.update(doc(plan(entry.moveId), entry.id), {
    [`done.${task.id}`]: done ? planMarkSchema.parse({ by: uid, at: now }) : deleteField(),
    updatedAt: now,
    updatedBy: uid,
  });
  const logged = event(entry.moveId, uid, now, {
    change: done ? "task_checked" : "task_unchecked",
    entryId: entry.id,
    title: entry.title,
    taskId: task.id,
    taskText: task.text,
  });
  batch.set(doc(activity(entry.moveId), logged.id), logged);
  return batch.commit();
}

/** Switches a day to its low-energy version or back. One field, for the same reason a mark is one field. */
export function setLowDay(entry: Pick<PlanEntry, "id" | "moveId" | "title">, low: boolean, uid: string): Promise<void> {
  const now = nowIso();
  const batch = writeBatch(db);
  batch.update(doc(plan(entry.moveId), entry.id), { lowDay: low, updatedAt: now, updatedBy: uid });
  const logged = event(entry.moveId, uid, now, { change: low ? "low_day_on" : "low_day_off", entryId: entry.id, title: entry.title });
  batch.set(doc(activity(entry.moveId), logged.id), logged);
  return batch.commit();
}

type EntryRef = Pick<PlanEntry, "id" | "moveId" | "title">;

/**
 * Adds one task with `arrayUnion` rather than rewriting the entry. A whole
 * write from a form that was open while the other phone marked a line would
 * erase that mark; this touches `tasks` and nothing else.
 */
export function addPlanTask(entry: EntryRef, task: PlanTask, uid: string): Promise<void> {
  const now = nowIso();
  const parsed = planTaskSchema.parse(task);
  const clean = Object.fromEntries(Object.entries(parsed).filter(([, v]) => v !== undefined));
  const batch = writeBatch(db);
  batch.update(doc(plan(entry.moveId), entry.id), { tasks: arrayUnion(clean), updatedAt: now, updatedBy: uid });
  const logged = event(entry.moveId, uid, now, { change: "task_added", entryId: entry.id, title: entry.title, taskId: parsed.id, taskText: parsed.text });
  batch.set(doc(activity(entry.moveId), logged.id), logged);
  return batch.commit();
}

/**
 * Removes one task and its mark, field by field, for the same reason. `task`
 * must be the stored object, since `arrayRemove` matches by equality; the
 * screen passes the one from the live entry.
 */
export function removePlanTask(entry: EntryRef, task: PlanTask, uid: string): Promise<void> {
  const now = nowIso();
  const batch = writeBatch(db);
  batch.update(doc(plan(entry.moveId), entry.id), {
    tasks: arrayRemove(task),
    [`done.${task.id}`]: deleteField(),
    updatedAt: now,
    updatedBy: uid,
  });
  const logged = event(entry.moveId, uid, now, { change: "task_removed", entryId: entry.id, title: entry.title, taskId: task.id, taskText: task.text });
  batch.set(doc(activity(entry.moveId), logged.id), logged);
  return batch.commit();
}
