import { describe, expect, it } from "vitest";
import {
  addTask,
  dayLabel,
  isDone,
  localDate,
  parsePlanImport,
  pickToday,
  planProgress,
  planToText,
  removeTask,
  visibleTasks,
  type PlanEntry,
} from "../plan";

const NOW = "2026-11-30T12:00:00.000Z";

function day(date: string, over: Partial<PlanEntry> = {}): PlanEntry {
  return {
    id: date,
    moveId: "m1",
    kind: "day",
    date,
    title: "Reset",
    order: 0,
    tasks: [
      { id: "a", who: "Nathan", tier: "must", text: "Break down boxes" },
      { id: "b", who: "Shelly", tier: "must", text: "Chiropractor", time: "4:45 PM" },
      { id: "c", who: "Shelly", tier: "more", text: "Sort one drawer" },
      { id: "d", who: "Shelly", tier: "low", text: "Pick one thing to donate" },
    ],
    done: {},
    updatedAt: NOW,
    updatedBy: "u1",
    ...over,
  };
}

const ctx = (existing: PlanEntry[] = []) => {
  let i = 0;
  return { moveId: "m1", uid: "u1", now: NOW, newId: () => `new${++i}`, existing };
};

describe("which day is today", () => {
  const entries = [day("2026-12-02"), day("2026-11-30"), day("2026-12-01")];

  it("opens on today when the plan has it", () => {
    expect(pickToday(entries, "2026-12-01")?.id).toBe("2026-12-01");
  });

  it("opens on the next day ahead when today is missing, and the last day once the plan is over", () => {
    expect(pickToday(entries, "2026-11-20")?.id).toBe("2026-11-30");
    expect(pickToday(entries, "2026-12-25")?.id).toBe("2026-12-02");
    expect(pickToday([], "2026-12-01")).toBeNull();
  });

  it("reads the date off the wall clock, not UTC", () => {
    expect(localDate(new Date(2026, 10, 30, 23, 30))).toBe("2026-11-30");
    expect(dayLabel("2026-11-30")).toEqual({ weekday: "Mon", day: "30", long: "Mon Nov 30" });
  });
});

describe("what a day shows", () => {
  it("shows must and more on a full day, and hides the low-energy version", () => {
    expect(visibleTasks(day("2026-11-30"), null).map((t) => t.id)).toEqual(["a", "b", "c"]);
  });

  it("shows the low-energy tasks and anything with a fixed time on a low-energy day", () => {
    expect(visibleTasks(day("2026-11-30", { lowDay: true }), null).map((t) => t.id)).toEqual(["b", "d"]);
  });

  it("narrows to one person", () => {
    expect(visibleTasks(day("2026-11-30"), "Nathan").map((t) => t.id)).toEqual(["a"]);
  });

  it("counts musts on a full day and low tasks on a low-energy day", () => {
    const marked = { a: { by: "u1", at: NOW }, d: { by: "u1", at: NOW } };
    expect(planProgress(day("2026-11-30", { done: marked }))).toEqual({ done: 1, of: 2 });
    expect(planProgress(day("2026-11-30", { done: marked, lowDay: true }))).toEqual({ done: 1, of: 1 });
  });

  it("does not read a mark off the prototype for a task named like an Object method", () => {
    const odd = day("2026-11-30", { tasks: [{ id: "constructor", who: "Nathan", tier: "must", text: "x" }, { id: "toString", who: "Nathan", tier: "must", text: "y" }] });
    expect(isDone(odd, "constructor")).toBe(false);
    expect(planProgress(odd)).toEqual({ done: 0, of: 2 });
  });

  it("removes a task together with its mark", () => {
    const next = removeTask(day("2026-11-30", { done: { a: { by: "u1", at: NOW } } }), "a");
    expect(next.tasks.map((t) => t.id)).toEqual(["b", "c", "d"]);
    expect(next.done).toEqual({});
    expect(addTask(next, { id: "e", who: "Both", tier: "must", text: "x" }).tasks).toHaveLength(4);
  });
});

describe("pasting a plan", () => {
  const text = JSON.stringify([
    { date: "2026-11-30", title: "Reset", dinner: "Sandwiches", tasks: [{ id: "a", who: "Nathan", text: "Break down boxes" }, { who: "Shelly", tier: "low", text: "Rest" }] },
    { id: "stays-out", title: "Stays out", tasks: [{ id: "sheets", who: "Both", text: "2 flat sheets" }] },
  ]);

  it("makes a day from an entry with a date and a list from one with an id", () => {
    const result = parsePlanImport(text, ctx());
    if (!result.ok) throw new Error(result.message);
    expect(result.entries.map((e) => [e.id, e.kind])).toEqual([["2026-11-30", "day"], ["stays-out", "list"]]);
    expect(result.entries[0]?.tasks.map((t) => [t.id, t.tier])).toEqual([["a", "must"], ["new1", "low"]]);
    expect(result.entries[0]).not.toHaveProperty("note");
    expect(result.entries[1]).not.toHaveProperty("date");
  });

  it("keeps the marks and the low-energy switch of a day pasted again", () => {
    const stored = day("2026-11-30", { lowDay: true, done: { a: { by: "u2", at: NOW }, gone: { by: "u2", at: NOW } } });
    const result = parsePlanImport(text, ctx([stored]));
    if (!result.ok) throw new Error(result.message);
    expect(result.entries[0]?.done).toEqual({ a: { by: "u2", at: NOW } });
    expect(result.entries[0]?.lowDay).toBe(true);
  });

  it("refuses text that is not a list, an entry with neither a date nor an id, and a repeated day", () => {
    expect(parsePlanImport("nope", ctx())).toMatchObject({ ok: false });
    expect(parsePlanImport(JSON.stringify([{ title: "Loose" }]), ctx())).toMatchObject({ ok: false });
    const twice = JSON.stringify([{ date: "2026-12-01", title: "A" }, { date: "2026-12-01", title: "B" }]);
    expect(parsePlanImport(twice, ctx())).toMatchObject({ ok: false });
    const sameIds = JSON.stringify([{ date: "2026-12-01", title: "A", tasks: [{ id: "x", who: "N", text: "1" }, { id: "x", who: "N", text: "2" }] }]);
    expect(parsePlanImport(sameIds, ctx())).toMatchObject({ ok: false });
  });
});

describe("copy as text", () => {
  it("writes days in date order with marks, meals and the checkpoint", () => {
    const text = planToText([
      day("2026-12-01", { title: "Second" }),
      day("2026-11-30", {
        dinner: "Sandwiches",
        stopAt: "9:00 PM",
        checkpoint: { question: "Is the purge out?", ifBehind: "Give it away free." },
        done: { a: { by: "u1", at: NOW } },
      }),
    ]);
    expect(text.indexOf("MON NOV 30")).toBeLessThan(text.indexOf("TUE DEC 1"));
    expect(text).toContain("[x] Nathan: Break down boxes");
    expect(text).toContain("[ ] Shelly: 4:45 PM, Chiropractor");
    expect(text).toContain("Dinner: Sandwiches");
    expect(text).toContain("Checkpoint: Is the purge out? If not: Give it away free.");
  });
});
