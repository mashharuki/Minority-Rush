import { useEffect, useState } from "react";

import { errorMessage } from "@/lib/types";

import type { PokerClient } from "./client";
import { readPreviousHands, type SetProgress } from "./handSet";
import type { TableView } from "./types";

type SetState = { ready: boolean; progress: SetProgress | null; previous: TableView[]; error: string | null };

/** The table screen is keyed by id. Each mount follows just this table's public continuation. */
export function useHandSet(client: PokerClient, id: number, follow: (id: number) => void): SetState {
  const [state, setState] = useState<SetState>({ ready: false, progress: null, previous: [], error: null });

  useEffect(() => {
    let disposed = false;
    let reading = false;
    let previous: TableView[] | undefined;
    const poll = async () => {
      if (reading || disposed) return;
      reading = true;
      try {
        const progress = await client.getSetProgress?.(id) ?? null;
        if (disposed) return;
        if (progress?.nextTable) {
          // A stale table link can still resume the same pair after both players continued.
          const next = await client.getTable(progress.nextTable);
          if (!disposed && next.mySeat) follow(next.id);
          return;
        }
        if (progress && previous === undefined) previous = await readPreviousHands(client, progress);
        if (disposed) return;
        setState({ ready: true, progress, previous: previous ?? [], error: null });
        if (!progress) clearInterval(timer);
      } catch (error) {
        if (!disposed) setState((current) => ({ ...current, error: errorMessage(error) }));
      } finally {
        reading = false;
      }
    };
    const timer = setInterval(() => void poll(), client.mode === "demo" ? 250 : 2_000);
    void poll();
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [client, id, follow]);

  return state;
}
