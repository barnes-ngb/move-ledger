import { z } from "zod";
import { planEntrySchema, planTaskSchema, planTierSchema, type PlanEntry, type PlanTask, type PlanTier } from "./schemas";

export type { PlanEntry, PlanTask, PlanTier };

/**
 * The plan: the days left before the move, each with its tasks, and the
 * standing lists beside them. See decisions/0010-plan-page.md.
 *
 * Everything here is pure. The repository writes what these return and the
 * screen calls these rather than deciding anything itself, so which tasks a
 * low-energy day shows and which day counts as today are tested once.
 */

/** The most tasks one entry holds. The schema enforces it; the screen stops offering Add at it. */
export const MAX_TASKS = 40;

/** What an activity event on the plan says happened. Goes in `payload.change` on a `plan_changed` event. */
export type PlanChange = "imported" | "task_checked" | "task_unchecked" | "task_added" | "task_removed" | "low_day_on" | "low_day_off";

export const PLAN_TIER_LABEL: Record<PlanTier, string> = {
  must: "Must",
  more: "If there is energy",
  low: "Low-energy version",
};

/** Drops keys whose value is undefined, on the entry and on each task. Firestore refuses an explicit undefined. */
export function planWithoutUndefined(entry: PlanEntry): PlanEntry {
  const strip = <T extends object>(o: T): T =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
  return { ...strip(entry), tasks: entry.tasks.map((t) => strip(t)) };
}

/** The local calendar date of a moment, YYYY-MM-DD. Local, because "today" is the day on the wall, not the day in UTC. */
export function localDate(now: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export function planDays(entries: readonly PlanEntry[]): PlanEntry[] {
  return entries.filter((e) => e.kind === "day").sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
}

export function planLists(entries: readonly PlanEntry[]): PlanEntry[] {
  return entries.filter((e) => e.kind === "list").sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

/**
 * The day the screen opens on: today when the plan has it, otherwise the
 * next day ahead, otherwise the last day. Null only when there are no days.
 */
export function pickToday(entries: readonly PlanEntry[], today: string): PlanEntry | null {
  const days = planDays(entries);
  return days.find((d) => d.date === today) ?? days.find((d) => (d.date ?? "") > today) ?? days[days.length - 1] ?? null;
}

/** "Mon 30" from "2026-11-30". Built from the parts so no time zone can move it a day. */
export function dayLabel(date: string): { weekday: string; day: string; long: string } {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const at = new Date(y, m - 1, d);
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][at.getDay()] ?? "";
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1] ?? "";
  return { weekday, day: String(d), long: `${weekday} ${month} ${d}` };
}

/** Everyone a plan names, in the order first seen, for the filter. */
export function planPeople(entry: PlanEntry): string[] {
  return [...new Set(entry.tasks.map((t) => t.who))];
}

/**
 * The tasks a day shows. On a low-energy day that is the `low` tasks and
 * anything with a fixed time, since an appointment does not move because the
 * day is hard. Otherwise it is `must` and `more`. A list shows everything.
 * `who` narrows to one person's tasks plus the ones that name nobody else.
 */
export function visibleTasks(entry: PlanEntry, who: string | null): PlanTask[] {
  const low = entry.kind === "day" && entry.lowDay === true;
  return entry.tasks.filter((t) => {
    if (who !== null && t.who !== who) return false;
    if (entry.kind === "list") return true;
    return low ? t.tier === "low" || t.time !== undefined : t.tier !== "low";
  });
}

/** An own-property check, so a task whose id is `constructor` or `toString` is not read as marked off the prototype. */
export function isDone(entry: PlanEntry, taskId: string): boolean {
  return Object.hasOwn(entry.done, taskId);
}

/** How many of the day's musts are marked, out of how many. The low-energy version counts its own tasks instead. */
export function planProgress(entry: PlanEntry): { done: number; of: number } {
  const low = entry.kind === "day" && entry.lowDay === true;
  const counted = entry.tasks.filter((t) => (entry.kind === "list" ? true : low ? t.tier === "low" : t.tier === "must"));
  return { done: counted.filter((t) => isDone(entry, t.id)).length, of: counted.length };
}

export function addTask(entry: PlanEntry, task: PlanTask): PlanEntry {
  return { ...entry, tasks: [...entry.tasks, task] };
}

/** Removes a task and its mark, so a mark never outlives the line it was on. */
export function removeTask(entry: PlanEntry, taskId: string): PlanEntry {
  const { [taskId]: _gone, ...done } = entry.done;
  return { ...entry, tasks: entry.tasks.filter((t) => t.id !== taskId), done };
}

/**
 * The paste-import shape. Looser than the stored document: no move, no
 * timestamps, no marks, task ids optional. A day's id is its date and a
 * list's id is given, so pasting a corrected plan lands on the same
 * documents. Unknown keys are dropped rather than refused.
 */
const importTaskSchema = z.object({
  id: planTaskSchema.shape.id.optional(),
  who: z.string().min(1).max(40),
  tier: planTierSchema.default("must"),
  text: z.string().min(1).max(240),
  time: z.string().max(40).optional(),
});

const importEntrySchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  title: z.string().min(1).max(80),
  note: z.string().max(400).optional(),
  lunch: z.string().max(160).optional(),
  dinner: z.string().max(160).optional(),
  stopAt: z.string().max(40).optional(),
  checkpoint: z.object({ question: z.string().min(1).max(200), ifBehind: z.string().min(1).max(400) }).optional(),
  tasks: z.array(importTaskSchema).max(MAX_TASKS).default([]),
});

export const planImportSchema = z.array(importEntrySchema).min(1).max(80);

export interface PlanImportContext {
  moveId: string;
  uid: string;
  now: string;
  newId: () => string;
  /** What is stored now. Marks on a task whose id survives the paste are kept. */
  existing: readonly PlanEntry[];
}

/**
 * Parses pasted text into stored documents, or returns one sentence saying
 * why it could not. An entry with a date is a day; one without is a list and
 * must carry an id. Marks and the low-energy switch on an entry already
 * stored are carried over, so correcting the plan does not uncheck the house.
 */
export function parsePlanImport(
  text: string,
  ctx: PlanImportContext
): { ok: true; entries: PlanEntry[] } | { ok: false; message: string; detail?: unknown } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { ok: false, message: "That is not a plan the app can read. It should start with [ and end with ].", detail: e };
  }
  const parsed = planImportSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first?.path.length ? ` at ${first.path.join(".")}` : "";
    return { ok: false, message: `The plan has a problem${where}: ${first?.message ?? "unknown"}.`, detail: parsed.error };
  }
  const seen = new Set<string>();
  const entries: PlanEntry[] = [];
  for (const [i, e] of parsed.data.entries()) {
    const id = e.date ?? e.id;
    if (!id) return { ok: false, message: `Entry ${i + 1} ("${e.title}") needs a date, or an id if it is a list.` };
    if (seen.has(id)) return { ok: false, message: `Two entries share "${id}". Each day and each list appears once.` };
    seen.add(id);
    const tasks: PlanTask[] = e.tasks.map((t) => ({ ...t, id: t.id ?? ctx.newId() }));
    const before = ctx.existing.find((x) => x.id === id);
    const kept = Object.fromEntries(Object.entries(before?.done ?? {}).filter(([taskId]) => tasks.some((t) => t.id === taskId)));
    const checked = planEntrySchema.safeParse({
      id,
      moveId: ctx.moveId,
      kind: e.date ? "day" : "list",
      date: e.date,
      title: e.title,
      note: e.note,
      order: i,
      lunch: e.lunch,
      dinner: e.dinner,
      stopAt: e.stopAt,
      checkpoint: e.checkpoint,
      tasks,
      lowDay: before?.lowDay,
      done: kept,
      updatedAt: ctx.now,
      updatedBy: ctx.uid,
    });
    if (!checked.success) {
      const first = checked.error.issues[0];
      return { ok: false, message: `Entry ${i + 1} ("${e.title}") has a problem: ${first?.message ?? "unknown"}.`, detail: checked.error };
    }
    entries.push(planWithoutUndefined(checked.data));
  }
  return { ok: true, entries };
}

/** The whole plan as plain text, for Copy as text. This is the export for this data. */
export function planToText(entries: readonly PlanEntry[]): string {
  const lines: string[] = [];
  const box = (entry: PlanEntry, t: PlanTask) => (isDone(entry, t.id) ? "[x]" : "[ ]");
  for (const day of planDays(entries)) {
    lines.push(`${dayLabel(day.date ?? "").long.toUpperCase()}: ${day.title}${day.lowDay ? " (low-energy day)" : ""}`);
    if (day.note) lines.push(day.note);
    for (const t of day.tasks) {
      const tier = t.tier === "must" ? "" : t.tier === "more" ? " (if there is energy)" : " (low-energy version)";
      lines.push(`  ${box(day, t)} ${t.who}: ${t.time ? `${t.time}, ` : ""}${t.text}${tier}`);
    }
    if (day.lunch) lines.push(`  Lunch: ${day.lunch}`);
    if (day.dinner) lines.push(`  Dinner: ${day.dinner}`);
    if (day.stopAt) lines.push(`  Stop at ${day.stopAt}`);
    if (day.checkpoint) lines.push(`  Checkpoint: ${day.checkpoint.question} If not: ${day.checkpoint.ifBehind}`);
    lines.push("");
  }
  for (const list of planLists(entries)) {
    lines.push(list.title.toUpperCase());
    if (list.note) lines.push(list.note);
    for (const t of list.tasks) lines.push(`  ${box(list, t)} ${t.text}${t.who ? ` (${t.who})` : ""}`);
    lines.push("");
  }
  return lines.join("\n").trimEnd() + "\n";
}
