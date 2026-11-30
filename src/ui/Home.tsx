import { useEffect } from "react";
import { isFurniture, isVoided, type Container } from "../domain";
import type { MoveContext } from "../hooks/useMove";
import { useCare } from "../hooks/useCare";
import { usePlan } from "../hooks/usePlan";
import { useContainers } from "../hooks/useContainers";
import { usePhotoCounts } from "../hooks/usePhotoCounts";
import { AddBox } from "./box/AddBox";
import { BoxDetail } from "./box/BoxDetail";
import { BoxList } from "./box/BoxList";
import { FindBox } from "./box/FindBox";
import { Care } from "./care/Care";
import { Plan } from "./plan/Plan";
import { SpaceAndWeight } from "./space/SpaceAndWeight";
import { WeighBoxes } from "./space/WeighBoxes";
import { useHistoryView } from "./history";
import { Button, Screen, SubscriptionFailed } from "./kit";
import { useOfferHome } from "./nav";

/**
 * `detail` carries the view it was opened from rather than routing back to a
 * fixed screen, so Back returns to the list with its filter text still in it.
 * The text lives here, on the view, for the same reason: unmounting the list
 * to show a box must not throw away what the person typed to find it.
 *
 * The view is held in session history rather than in `useState`, so the system
 * back gesture moves through these screens instead of closing the app. See
 * `src/ui/history.ts`. Every field here survives `structuredClone`, which is
 * what the browser does to it, and the nested `from` travels with the rest.
 */
type View =
  | { name: "home" }
  /**
   * `draftId` is the box Add box is standing on, kept in the history entry
   * so a reload or a relaunch lands back on the same draft rather than
   * reserving a second number for a box that already has one.
   */
  | { name: "add"; draftId?: string }
  /** Add box in its furniture form. Its own entry so a reload comes back to the same piece. ADR-0008. */
  | { name: "addFurniture"; draftId?: string }
  | { name: "find" }
  | { name: "list"; query: string }
  | { name: "detail"; id: string; from: View }
  /** The care team: the doctors the household is choosing for after the move. See decisions/0006-care-page.md. */
  | { name: "care" }
  /** The plan: the days left before the move and their tasks. See decisions/0010-plan-page.md. */
  | { name: "plan" }
  /** Size and weight against the container, and the screen that weighs boxes one after another. ADR-0007. */
  | { name: "space" }
  | { name: "weigh" };

/** The move overview. Stable so it can be the root of the history slot. */
const HOME: View = { name: "home" };

/** What the back control on box detail says, given where it was opened from. */
function backLabel(from: View): string {
  if (from.name === "list") return "Back to the list";
  if (from.name === "find") return "Back to find";
  if (from.name === "space") return "Back to Space and weight";
  return "Back";
}

export function Home({ ctx, uid, onSetup }: { ctx: MoveContext; uid: string; onSetup: () => void }) {
  const nav = useHistoryView<View>("move", HOME);
  const view = nav.view;
  const { containers, loaded, failed, retry } = useContainers(ctx.move?.id ?? null);
  const photoCounts = usePhotoCounts(ctx.move?.id ?? null, view.name === "list");
  const care = useCare(ctx.move?.id ?? null, view.name === "care");
  const plan = usePlan(ctx.move?.id ?? null, view.name === "plan");

  // A link ending in ?plan opens the plan, so it can be sent in a message.
  // Only from the overview, and the query is dropped once it has been used,
  // so a reload or a later launch does not push the screen a second time.
  const openView = nav.open;
  const atHome = view.name === "home";
  useEffect(() => {
    if (!atHome || !new URLSearchParams(window.location.search).has("plan")) return;
    window.history.replaceState(window.history.state, "", window.location.pathname);
    openView({ name: "plan" });
  }, [atHome, openView]);

  // Every screen under this one goes home through the header title. Add box
  // is the exception and takes the header itself, because leaving it means
  // answering for the draft first.
  useOfferHome(view.name !== "add" && view.name !== "addFurniture", nav.home);

  if (!ctx.move || !ctx.me) return null;
  const moveId = ctx.move.id;

  // Containers are subscribed here rather than in useMove, so the failure is
  // answered here too. Falling through would show a box count of zero and let
  // Add box reserve a number against an empty list, which is the one mistake
  // in this app that a marker makes permanent. `loaded` covers the other way
  // the list can be empty, which is not having arrived yet.
  if (failed) return <SubscriptionFailed title="Cannot load your boxes" onRetry={retry} />;

  if (view.name === "addFurniture") {
    return (
      <AddBox
        kind="furniture"
        photoEstimateOn={ctx.move?.aiEnabled === true}
        moveId={moveId}
        me={ctx.me}
        containers={containers}
        loaded={loaded}
        zones={ctx.zones}
        uid={uid}
        draftId={view.draftId}
        onDraft={(draftId) => nav.update({ name: "addFurniture", draftId })}
        // Back to Space and weight, where it was opened, so the total updates in front of you.
        onLeave={nav.back}
      />
    );
  }

  if (view.name === "add") {
    return (
      <AddBox
        moveId={moveId}
        me={ctx.me}
        containers={containers}
        loaded={loaded}
        zones={ctx.zones}
        uid={uid}
        draftId={view.draftId}
        // Replaces the entry rather than pushing one: it is the same screen,
        // and back should still return to wherever Add box was opened from.
        onDraft={(draftId) => nav.update({ name: "add", draftId })}
        onLeave={nav.home}
      />
    );
  }

  if (view.name === "care") {
    return (
      <Care
        moveId={moveId}
        uid={uid}
        needs={care.needs}
        loaded={care.loaded}
        failed={care.failed}
        retry={care.retry}
        onBack={nav.back}
      />
    );
  }

  if (view.name === "plan") {
    return (
      <Plan
        moveId={moveId}
        uid={uid}
        entries={plan.entries}
        loaded={plan.loaded}
        failed={plan.failed}
        retry={plan.retry}
        onBack={nav.back}
      />
    );
  }

  if (view.name === "space") {
    return (
      <SpaceAndWeight
        moveId={moveId}
        move={ctx.move}
        containers={containers}
        loaded={loaded}
        zones={ctx.zones}
        onWeigh={() => nav.open({ name: "weigh" })}
        onAddFurniture={() => nav.open({ name: "addFurniture" })}
        onOpenBox={(c) => nav.open({ name: "detail", id: c.id, from: view })}
        onBack={nav.back}
      />
    );
  }

  if (view.name === "weigh") {
    // Not arrived is not empty. "Every box has a weight" in the tick before the
    // first delivery would be false.
    if (!loaded) {
      return (
        <Screen title="Weigh boxes" onBack={nav.back}>
          <p className="text-slate-400">Loading</p>
        </Screen>
      );
    }
    return <WeighBoxes moveId={moveId} containers={containers} zones={ctx.zones} uid={uid} onBack={nav.back} />;
  }

  if (view.name === "find") {
    const from: View = view;
    return (
      <FindBox
        containers={containers}
        zones={ctx.zones}
        onOpen={(c) => nav.open({ name: "detail", id: c.id, from })}
        onBack={nav.back}
      />
    );
  }

  if (view.name === "list") {
    const from: View = view;
    return (
      <BoxList
        containers={containers}
        loaded={loaded}
        zones={ctx.zones}
        photoCounts={photoCounts}
        query={view.query}
        // The filter text replaces this entry rather than pushing one. It is
        // the same screen, and a person who typed eight letters to find a box
        // should not have to press back eight times to leave it.
        onQueryChange={(query) => nav.update({ name: "list", query })}
        onOpen={(c) => nav.open({ name: "detail", id: c.id, from })}
        onBack={nav.back}
      />
    );
  }

  if (view.name === "detail") {
    const found = containers.find((c) => c.id === view.id);
    // Not arrived is not gone. After a reload on this screen the list is empty
    // for a tick, and saying the box is gone in that tick is false.
    if (!found && !loaded) {
      return (
        <Screen title="Loading" onBack={nav.back}>
          {null}
        </Screen>
      );
    }
    if (!found) {
      return (
        <Screen title="That box is gone" onBack={nav.back}>
          {null}
        </Screen>
      );
    }
    return (
      <BoxDetail
        moveId={moveId}
        container={found as Container}
        zones={ctx.zones}
        uid={uid}
        contentsListOn={ctx.move?.aiEnabled === true}
        backLabel={backLabel(view.from)}
        onBack={nav.back}
      />
    );
  }

  // What the box list shows, which leaves voided boxes out. A count that
  // includes them disagrees with the list one tap away.
  const inUse = containers.filter((c) => !isVoided(c));
  // Boxes and furniture are counted apart, so fourteen pieces of furniture do
  // not read as fourteen more boxes. "Yours" is boxes: it is about the number
  // range each person writes on cardboard. APPLY-23.
  const inUseBoxes = inUse.filter((c) => !isFurniture(c));
  const pieceCount = inUse.length - inUseBoxes.length;
  const mine = inUseBoxes.filter((c) => c.ownerMemberId === ctx.me!.id).length;

  return (
    <div className="flex min-h-full flex-col justify-between p-6">
      <div className="flex flex-col gap-2">
        <h2 className="text-2xl font-semibold text-slate-100">{ctx.move.name}</h2>
        {/* Doc 04 section 1: a person who has not started is not shown a row
            of zeroes. Three lines explaining the physical system, and the
            route to room setup, because a move with no rooms has no color to
            write on a box. */}
        {/* Before the first delivery the list is empty because nothing has
            arrived, and explaining the system to somebody forty boxes in is
            wrong for that tick. */}
        {!loaded ? (
          <p className="text-slate-400">Loading</p>
        ) : inUse.length === 0 ? (
          <div className="flex flex-col gap-1 text-slate-400">
            <p>Every box gets a number and a room color.</p>
            <p>You write both on the box with a marker.</p>
            <p>Photograph what is inside before you seal it.</p>
          </div>
        ) : (
          <p className="text-slate-400">
            {inUseBoxes.length} box{inUseBoxes.length === 1 ? "" : "es"}, {mine} of them yours.
            {pieceCount > 0 ? ` ${pieceCount} ${pieceCount === 1 ? "piece" : "pieces"} of furniture.` : ""}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-4">
        <Button onClick={() => nav.open({ name: "add" })}>Add a box</Button>
        <Button onClick={() => nav.open({ name: "plan" })} tone="quiet">
          See today's plan
        </Button>
        <Button onClick={() => nav.open({ name: "find" })} tone="quiet">
          Find a box
        </Button>
        <Button onClick={() => nav.open({ name: "list", query: "" })} tone="quiet">
          See all boxes
        </Button>
        <Button onClick={() => nav.open({ name: "space" })} tone="quiet">
          Space and weight
        </Button>
        <Button onClick={() => nav.open({ name: "care" })} tone="quiet">
          See the care team
        </Button>
        <button onClick={onSetup} className="min-h-14 text-slate-400 underline">
          Rooms and members
        </button>
      </div>
    </div>
  );
}
