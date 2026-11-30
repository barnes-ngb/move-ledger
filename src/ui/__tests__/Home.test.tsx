import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Container, Move, MoveMember } from "../../domain";
import type { MoveContext } from "../../hooks/useMove";
import { makeContainer, makeZone } from "../../domain/__tests__/factories";

/**
 * The screens under the move, and the gesture that moves between them.
 *
 * The four screens are stubbed. What is being asserted is the navigation: a
 * pop returns to the screen before it rather than closing the app, and it
 * returns with the state that screen was left in, which is the origin tracking
 * APPLY-08 built and this run had to keep.
 *
 * The hooks are stubbed for the usual reason: they reach `lib/firebase`, which
 * initializes an app at import.
 */
const container: Container = makeContainer({ id: "c1", displayCode: "042" });

/** What the containers hook hands back. Reset before every test. */
const listener: { containers: Container[]; loaded: boolean } = { containers: [container], loaded: true };

vi.mock("../../hooks/useContainers", () => ({
  useContainers: () => ({ ...listener, failed: false, retry: () => undefined }),
}));
vi.mock("../../hooks/usePhotoCounts", () => ({ usePhotoCounts: () => ({}) }));
vi.mock("../../hooks/useCare", () => ({
  useCare: () => ({ needs: [], loaded: true, failed: false, retry: () => undefined }),
}));

vi.mock("../box/AddBox", () => ({
  AddBox: ({
    draftId,
    onDraft,
    onLeave,
  }: {
    draftId?: string;
    onDraft?: (id: string) => void;
    onLeave: () => void;
  }) => (
    <div>
      <p>on add box{draftId ? `, draft ${draftId}` : ""}</p>
      <button onClick={() => onDraft?.("c9")}>reserve c9</button>
      <button onClick={onLeave}>leave add box</button>
    </div>
  ),
}));

vi.mock("../box/FindBox", () => ({
  FindBox: ({ onBack }: { onBack: () => void }) => (
    <div>
      <p>on find</p>
      <button onClick={onBack}>find back</button>
    </div>
  ),
}));

vi.mock("../box/BoxList", () => ({
  BoxList: ({
    query,
    onQueryChange,
    onOpen,
    onBack,
  }: {
    query: string;
    onQueryChange: (q: string) => void;
    onOpen: (c: Container) => void;
    onBack: () => void;
  }) => (
    <div>
      <p>on the list, filtered by "{query}"</p>
      <button onClick={() => onQueryChange("kettle")}>type kettle</button>
      <button onClick={() => onOpen(container)}>open box 042</button>
      <button onClick={onBack}>list back</button>
    </div>
  ),
}));

vi.mock("../../hooks/usePlan", () => ({
  usePlan: () => ({ entries: [], loaded: true, failed: false, retry: () => undefined }),
}));
vi.mock("../plan/Plan", () => ({
  Plan: ({ onBack }: { onBack: () => void }) => (
    <div>
      <p>on the plan</p>
      <button onClick={onBack}>plan back</button>
    </div>
  ),
}));

vi.mock("../care/Care", () => ({
  Care: ({ onBack }: { onBack: () => void }) => (
    <div>
      <p>on the care team</p>
      <button onClick={onBack}>care back</button>
    </div>
  ),
}));

vi.mock("../space/SpaceAndWeight", () => ({
  SpaceAndWeight: ({ onWeigh, onBack }: { onWeigh: () => void; onBack: () => void }) => (
    <div>
      <p>on space and weight</p>
      <button onClick={onWeigh}>weigh</button>
      <button onClick={onBack}>space back</button>
    </div>
  ),
}));

vi.mock("../space/WeighBoxes", () => ({
  WeighBoxes: ({ onBack }: { onBack: () => void }) => (
    <div>
      <p>weighing</p>
      <button onClick={onBack}>weigh back</button>
    </div>
  ),
}));

vi.mock("../box/BoxDetail", () => ({
  BoxDetail: ({ backLabel, onBack }: { backLabel: string; onBack: () => void }) => (
    <div>
      <p>on box 042</p>
      <button onClick={onBack}>{backLabel}</button>
    </div>
  ),
}));

const { Home } = await import("../Home");

const move: Move = {
  id: "m1",
  name: "KC to DFW",
  status: "packing",
  memberUids: ["uid-1"],
  createdAt: "2026-08-16T12:00:00.000Z",
  updatedAt: "2026-08-16T12:00:00.000Z",
};

const me: MoveMember = {
  id: "mem1",
  moveId: "m1",
  uid: "uid-1",
  displayName: "Nathan",
  role: "owner",
  numberRangeStart: 1,
  numberRangeEnd: 499,
};

const ctx: MoveContext = {
  loading: false,
  failed: false,
  retry: () => undefined,
  move,
  movePending: false,
  moveFromServer: true,
  members: [me],
  zones: [makeZone()],
  locations: [],
  me,
};

function open() {
  render(<Home ctx={ctx} uid="uid-1" onSetup={() => undefined} />);
}

/** The gesture. jsdom pops the entry and raises `popstate`, same as a phone. */
async function pressSystemBack() {
  window.history.back();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  window.history.replaceState(null, "");
  listener.containers = [container];
  listener.loaded = true;
});

describe("the move overview and the screens under it", () => {
  it("comes back to the move when the phone's back gesture fires", async () => {
    open();
    fireEvent.click(screen.getByText("See all boxes"));
    expect(screen.getByText(/on the list/)).toBeDefined();

    await pressSystemBack();
    await waitFor(() => expect(screen.getByText("Add a box")).toBeDefined());
  });

  it("reaches the plan from the overview and comes back the same way", async () => {
    open();
    fireEvent.click(screen.getByText("See today's plan"));
    expect(screen.getByText("on the plan")).toBeDefined();
    await pressSystemBack();
    await waitFor(() => expect(screen.getByText("Add a box")).toBeDefined());
  });

  it("opens the plan from a link ending in ?plan and drops the query", async () => {
    window.history.replaceState(window.history.state, "", "/?plan");
    open();
    await waitFor(() => expect(screen.getByText("on the plan")).toBeDefined());
    expect(window.location.search).toBe("");
    await pressSystemBack();
    await waitFor(() => expect(screen.getByText("Add a box")).toBeDefined());
  });

  it("reaches the care team from the overview and comes back the same way", async () => {
    open();
    fireEvent.click(screen.getByText("See the care team"));
    expect(screen.getByText("on the care team")).toBeDefined();
    await pressSystemBack();
    await waitFor(() => expect(screen.getByText("Add a box")).toBeDefined());
  });

  it("reaches Space and weight from the overview, and Weigh boxes from there, and back up each step", async () => {
    open();
    fireEvent.click(screen.getByText("Space and weight"));
    expect(screen.getByText("on space and weight")).toBeDefined();
    fireEvent.click(screen.getByText("weigh"));
    expect(screen.getByText("weighing")).toBeDefined();
    fireEvent.click(screen.getByText("weigh back"));
    await waitFor(() => expect(screen.getByText("on space and weight")).toBeDefined());
    fireEvent.click(screen.getByText("space back"));
    await waitFor(() => expect(screen.getByText("Add a box")).toBeDefined());
  });

  it("comes back from Find the same way", async () => {
    open();
    fireEvent.click(screen.getByText("Find a box"));
    await pressSystemBack();
    await waitFor(() => expect(screen.getByText("Add a box")).toBeDefined());
  });

  it("returns a box to the list it was opened from, with the filter text still in it", async () => {
    open();
    fireEvent.click(screen.getByText("See all boxes"));
    fireEvent.click(screen.getByText("type kettle"));
    fireEvent.click(screen.getByText("open box 042"));
    expect(screen.getByText("on box 042")).toBeDefined();

    await pressSystemBack();
    await waitFor(() => expect(screen.getByText(/filtered by "kettle"/)).toBeDefined());
  });

  it("names where back goes, since the box was opened from the list", () => {
    open();
    fireEvent.click(screen.getByText("See all boxes"));
    fireEvent.click(screen.getByText("open box 042"));
    expect(screen.getByText("Back to the list")).toBeDefined();
  });

  it("leaves the list in one press however much was typed into it", async () => {
    open();
    fireEvent.click(screen.getByText("See all boxes"));
    fireEvent.click(screen.getByText("type kettle"));

    await pressSystemBack();
    await waitFor(() => expect(screen.getByText("Add a box")).toBeDefined());
  });

  it("sends the on-screen back control down the same path", async () => {
    open();
    fireEvent.click(screen.getByText("See all boxes"));
    fireEvent.click(screen.getByText("list back"));
    await waitFor(() => expect(screen.getByText("Add a box")).toBeDefined());
  });

  /**
   * The draft travels in the history entry so a reload lands back on it. The
   * entry is replaced rather than pushed: back from Add box must still return
   * to the move in one press, draft or no draft.
   */
  it("holds the draft Add box is on in the history entry, without a new entry", async () => {
    open();
    fireEvent.click(screen.getByText("Add a box"));
    const depthBefore = (window.history.state?.moveLedgerNav?.depth ?? 0) as number;

    fireEvent.click(screen.getByText("reserve c9"));

    expect(screen.getByText("on add box, draft c9")).toBeDefined();
    expect(window.history.state?.moveLedgerNav?.views?.move).toEqual({ name: "add", draftId: "c9" });
    expect(window.history.state?.moveLedgerNav?.depth).toBe(depthBefore);

    await pressSystemBack();
    await waitFor(() => expect(screen.getByText("See all boxes")).toBeDefined());
  });

  it("leaves Add box for the move", async () => {
    open();
    fireEvent.click(screen.getByText("Add a box"));
    expect(screen.getByText("on add box")).toBeDefined();

    fireEvent.click(screen.getByText("leave add box"));
    await waitFor(() => expect(screen.getByText("See all boxes")).toBeDefined());
  });
});

/**
 * Before the containers listener has delivered, an empty list means nothing
 * has arrived, not that there are no boxes. After a reload the cache answers
 * in a tick, and in that tick the overview explained the system to somebody
 * forty boxes in and box detail said the box was gone.
 */
describe("before the containers listener has spoken", () => {
  it("says Loading rather than showing the empty overview", () => {
    listener.containers = [];
    listener.loaded = false;
    open();
    expect(screen.getByText("Loading")).toBeDefined();
    expect(screen.queryByText(/Every box gets a number/)).toBeNull();
  });

  it("says Loading on box detail rather than that the box is gone", () => {
    window.history.replaceState(
      { moveLedgerNav: { depth: 1, views: { move: { name: "detail", id: "c1", from: { name: "home" } } } } },
      ""
    );
    listener.containers = [];
    listener.loaded = false;
    open();
    expect(screen.getByText("Loading")).toBeDefined();
    expect(screen.queryByText("That box is gone")).toBeNull();
  });

  it("says the box is gone once the listener has delivered without it", () => {
    window.history.replaceState(
      { moveLedgerNav: { depth: 1, views: { move: { name: "detail", id: "c1", from: { name: "home" } } } } },
      ""
    );
    listener.containers = [];
    open();
    expect(screen.getByText("That box is gone")).toBeDefined();
  });
});

describe("the overview count", () => {
  it("counts what the box list shows, which leaves voided boxes out", () => {
    listener.containers = [
      container,
      makeContainer({ id: "c2", sequenceNumber: 2, displayCode: "002", voidedAt: "2026-10-17T00:00:00.000Z" }),
    ];
    open();
    expect(screen.getByText("1 box, 1 of them yours.")).toBeDefined();
  });
});

describe("the overview count with furniture", () => {
  it("counts furniture apart from boxes", () => {
    listener.containers = [
      container,
      makeContainer({ id: "c2", sequenceNumber: 2, displayCode: "002", type: "furniture", size: "other", volumeCuFt: 20 }),
      makeContainer({ id: "c3", sequenceNumber: 3, displayCode: "003", type: "appliance", size: "other", volumeCuFt: 20 }),
    ];
    open();
    expect(screen.getByText("1 box, 1 of them yours. 2 pieces of furniture.")).toBeDefined();
  });
});
