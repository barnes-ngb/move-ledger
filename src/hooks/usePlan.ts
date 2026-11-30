import { useCallback, useEffect, useState } from "react";
import type { PlanEntry } from "../domain";
import { watchPlan } from "../repositories";

export interface PlanSet {
  entries: PlanEntry[];
  /** The listener has delivered at least once. Before that an empty list says nothing. */
  loaded: boolean;
  /** The listener stopped. `entries` holds whatever arrived before that. */
  failed: boolean;
  retry: () => void;
}

/**
 * Opened only while `active`, because the plan screen is one screen among
 * several and nothing else on the move reads this collection. The persistent
 * cache serves it offline, the same as every other listener.
 */
export function usePlan(moveId: string | null, active: boolean): PlanSet {
  const [entries, setEntries] = useState<PlanEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setLoaded(false);
    if (!moveId || !active) {
      setEntries([]);
      return;
    }
    return watchPlan(
      moveId,
      (next) => {
        setEntries(next);
        setLoaded(true);
      },
      () => setFailed(true)
    );
  }, [moveId, active, attempt]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);

  return { entries, loaded, failed, retry };
}
