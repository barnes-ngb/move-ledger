import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { PlanEntry } from "../../../domain";

/**
 * The plan screen. The repository is stubbed because it reaches
 * `lib/firebase`, which initializes an app at import; what is asserted is
 * what the screen hands it.
 */
const marks: Array<{ entry: string; task: string; done: boolean }> = [];
const lows: Array<{ entry: string; low: boolean }> = [];
const saved: Array<{ entries: PlanEntry[]; change: string }> = [];
const edits: Array<{ kind: "add" | "remove"; entry: PlanEntry; task: { id: string; text: string; who?: string; tier?: string } }> = [];

vi.mock("../../../repositories", () => ({
  setTaskDone: async (entry: { id: string }, task: { id: string }, done: boolean) => {
    marks.push({ entry: entry.id, task: task.id, done });
  },
  setLowDay: async (entry: { id: string }, low: boolean) => {
    lows.push({ entry: entry.id, low });
  },
  addPlanTask: async (entry: PlanEntry, task: { id: string; text: string }) => {
    edits.push({ kind: "add", entry, task });
  },
  removePlanTask: async (entry: PlanEntry, task: { id: string; text: string }) => {
    edits.push({ kind: "remove", entry, task });
  },
  savePlanEntries: (entries: PlanEntry[], _uid: string, detail: { change: string }) => {
    saved.push({ entries, change: detail.change });
    return { value: entries, written: Promise.resolve() };
  },
  writeInBackground: (work: Promise<unknown>) => {
    void work;
  },
}));

vi.mock("../../../repositories/shared", () => ({
  newId: (() => {
    let i = 0;
    return () => `new${++i}`;
  })(),
  nowIso: () => "2026-11-30T12:00:00.000Z",
}));

const { Plan } = await import("../Plan");

const NOW = "2026-11-30T12:00:00.000Z";

const monday: PlanEntry = {
  id: "2026-11-30",
  moveId: "m1",
  kind: "day",
  date: "2026-11-30",
  title: "Reset the house",
  order: 0,
  dinner: "Sandwiches",
  stopAt: "9:00 PM",
  checkpoint: { question: "Is the purge at the curb?", ifBehind: "Give it away free." },
  tasks: [
    { id: "a", who: "Nathan", tier: "must", text: "Break down the recycling" },
    { id: "b", who: "Shelly", tier: "must", text: "Chiropractor", time: "4:45 PM" },
    { id: "c", who: "Shelly", tier: "more", text: "Sort one drawer" },
    { id: "d", who: "Shelly", tier: "low", text: "Pick one thing to donate" },
  ],
  done: { a: { by: "u1", at: NOW } },
  updatedAt: NOW,
  updatedBy: "u1",
};
const tuesday: PlanEntry = { ...monday, id: "2026-12-01", date: "2026-12-01", title: "Gumbo night", tasks: [], done: {}, checkpoint: undefined };
const staysOut: PlanEntry = {
  id: "stays-out",
  moveId: "m1",
  kind: "list",
  title: "Stays out until the end",
  order: 0,
  tasks: [{ id: "sheets", who: "Both", tier: "must", text: "2 flat sheets" }],
  done: {},
  updatedAt: NOW,
  updatedBy: "u1",
};

function show(entries: PlanEntry[], over: { loaded?: boolean; failed?: boolean; today?: string } = {}) {
  return render(
    <Plan
      moveId="m1"
      uid="u1"
      entries={entries}
      loaded={over.loaded ?? true}
      failed={over.failed ?? false}
      retry={() => undefined}
      onBack={() => undefined}
      today={over.today ?? "2026-11-30"}
    />
  );
}

beforeEach(() => {
  marks.length = 0;
  lows.length = 0;
  saved.length = 0;
  edits.length = 0;
});

describe("the plan", () => {
  it("opens on today with its tasks, dinner, stop time and checkpoint", () => {
    show([tuesday, monday, staysOut]);
    expect(screen.getByText("Reset the house")).toBeDefined();
    expect(screen.getByText("Mon Nov 30 · Today")).toBeDefined();
    expect(screen.getByText("1 of 2 musts done")).toBeDefined();
    expect(screen.getByText("Sandwiches")).toBeDefined();
    expect(screen.getByText("9:00 PM")).toBeDefined();
    expect(screen.getByText("Is the purge at the curb?")).toBeDefined();
    expect(screen.queryByText("Pick one thing to donate")).toBeNull();
  });

  it("marks a task with one tap and unmarks a marked one", () => {
    show([monday]);
    fireEvent.click(screen.getByRole("checkbox", { name: /Sort one drawer/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Break down the recycling/ }));
    expect(marks).toEqual([
      { entry: "2026-11-30", task: "c", done: true },
      { entry: "2026-11-30", task: "a", done: false },
    ]);
  });

  it("narrows to one person and switches the day to its low-energy version", () => {
    show([monday]);
    fireEvent.click(screen.getByRole("button", { name: "Nathan" }));
    expect(screen.queryByText("Chiropractor")).toBeNull();
    fireEvent.click(screen.getByText("Switch to a low-energy day"));
    expect(lows).toEqual([{ entry: "2026-11-30", low: true }]);
  });

  it("shows the low-energy tasks and fixed times once the day is switched", () => {
    show([{ ...monday, lowDay: true }]);
    expect(screen.getByText("Pick one thing to donate")).toBeDefined();
    expect(screen.getByText("Chiropractor")).toBeDefined();
    expect(screen.queryByText("Break down the recycling")).toBeNull();
    expect(screen.getByText("Show the full day")).toBeDefined();
  });

  it("moves to another day and to the lists", () => {
    show([monday, tuesday, staysOut]);
    fireEvent.click(screen.getByRole("tab", { name: "Tue Dec 1" }));
    expect(screen.getByText("Gumbo night")).toBeDefined();
    fireEvent.click(screen.getByRole("tab", { name: "Lists" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /2 flat sheets/ }));
    expect(marks).toEqual([{ entry: "stays-out", task: "sheets", done: true }]);
  });

  it("adds a task to the day on screen", () => {
    show([monday]);
    fireEvent.click(screen.getByText("Add a task"));
    fireEvent.change(screen.getByLabelText("Task"), { target: { value: "Return the library books" } });
    fireEvent.click(screen.getByText("Save task"));
    expect(edits[0]?.kind).toBe("add");
    expect(edits[0]?.task).toMatchObject({ who: "Nathan", tier: "must", text: "Return the library books" });
    expect(saved).toHaveLength(0);
  });

  it("writes an edit against the entry as it stands, not as it was when the form opened", () => {
    const view = show([monday]);
    fireEvent.click(screen.getByText("Add a task"));
    const marked = { ...monday, done: { ...monday.done, c: { by: "u2", at: NOW } } };
    view.rerender(
      <Plan moveId="m1" uid="u1" entries={[marked]} loaded failed={false} retry={() => undefined} onBack={() => undefined} today="2026-11-30" />
    );
    fireEvent.change(screen.getByLabelText("Task"), { target: { value: "Late addition" } });
    fireEvent.click(screen.getByText("Save task"));
    expect(edits[0]?.entry.done).toHaveProperty("c");
  });

  it("removes a task only after a confirmation", () => {
    show([monday]);
    fireEvent.click(screen.getByText("Remove tasks"));
    fireEvent.click(screen.getByLabelText("Remove: Sort one drawer"));
    expect(edits).toHaveLength(0);
    fireEvent.click(screen.getByText("Remove it"));
    expect(edits[0]).toMatchObject({ kind: "remove", task: { id: "c" } });
  });

  it("takes a pasted plan and refuses a bad one with a sentence", () => {
    show([]);
    expect(screen.getByText("No plan yet.")).toBeDefined();
    fireEvent.click(screen.getByText("Paste a plan"));
    fireEvent.change(screen.getByLabelText("Plan"), { target: { value: "not a plan" } });
    fireEvent.click(screen.getByText("Save this plan"));
    expect(screen.getByText(/not a plan the app can read/)).toBeDefined();
    expect(saved).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Plan"), {
      target: { value: JSON.stringify([{ date: "2026-12-02", title: "Midweek", tasks: [{ who: "Nathan", text: "Teardown" }] }]) },
    });
    fireEvent.click(screen.getByText("Save this plan"));
    expect(saved[0]?.change).toBe("imported");
    expect(saved[0]?.entries[0]).toMatchObject({ id: "2026-12-02", kind: "day", moveId: "m1" });
  });

  it("says so while loading and when the listener has stopped", () => {
    const first = show([], { loaded: false });
    expect(screen.getByText("Loading")).toBeDefined();
    first.unmount();
    show([], { failed: true });
    expect(screen.getByText("Cannot load the plan")).toBeDefined();
  });
});
