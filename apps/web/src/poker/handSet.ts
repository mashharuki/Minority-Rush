import type { PokerClient } from "./client";
import type { PokerAction, Seat, TableView } from "./types";

export const SET_HANDS = 3;

export type SetProgress = {
  previousHand: number | null;
  completedBefore: number;
  nextTable: number | null;
  agreedA: boolean;
  agreedB: boolean;
  closed: boolean;
};

export const firstHand = (): SetProgress => ({
  previousHand: null,
  completedBefore: 0,
  nextTable: null,
  agreedA: false,
  agreedB: false,
  closed: false,
});

export function nextHand(view: TableView, progress: SetProgress): SetProgress {
  if (view.phase !== "settled") {
    return { ...firstHand(), previousHand: progress.previousHand, completedBefore: progress.completedBefore };
  }
  if (progress.completedBefore + 1 === SET_HANDS) return firstHand();
  return { ...firstHand(), previousHand: view.id, completedBefore: progress.completedBefore + 1 };
}

export const seatAt = (index: number): Seat => index % 2 === 0 ? "A" : "B";

export function handNet(view: TableView): number | null {
  if (view.phase !== "settled" || !view.fundsConfirmed || !view.mySeat || !view.winner) return null;
  if (view.winner === view.mySeat) return view.mySeat === "A" ? view.contribB : view.contribA;
  return -(view.mySeat === "A" ? view.contribA : view.contribB);
}

export function rush(net: number): string {
  return `${net > 0 ? "+" : net < 0 ? "−" : ""}${Math.abs(net)} RUSH`;
}

const PAST: Record<PokerAction, string> = {
  check: "checked",
  bet: "bet 1 RUSH",
  call: "called for 1 RUSH",
  fold: "folded",
};

export function actionText(action: PokerAction, seat: Seat, viewer: Seat | null): string {
  return `${seat === viewer ? "You" : "Your opponent"} ${PAST[action]}.`;
}

export function exchange(view: TableView): string {
  const moves = view.history.map((action, index) => actionText(action, seatAt(index), view.mySeat));
  if (view.endKind === "timeout" && view.winner) {
    moves.push(view.winner === view.mySeat ? "Your opponent ran out of time." : "You ran out of time.");
  }
  return moves.join(" ");
}

export function previousHandNote(previous: TableView, current: TableView): string {
  const checkBet = (hand: TableView) =>
    hand.mySeat === "A" && hand.history[0] === "check" && hand.history[1] === "bet";
  if (checkBet(previous) && checkBet(current)) {
    const response = previous.history[2];
    const last = response ? actionText(response, "A", previous.mySeat)
      : previous.endKind === "timeout" ? "You ran out of time." : "";
    return ["Last hand, your opponent also bet after you checked.", last].filter(Boolean).join(" ");
  }
  return `Last hand: ${exchange(previous)}`;
}

/** Only links to settled tables within the current set are followed backwards. */
export async function readPreviousHands(client: PokerClient, progress: SetProgress): Promise<TableView[]> {
  const hands: TableView[] = [];
  let id = progress.previousHand;
  while (id !== null && hands.length < progress.completedBefore) {
    const hand = await client.getTable(id);
    if (handNet(hand) === null) throw new Error("Previous hand is still loading");
    hands.unshift(hand);
    id = hands.length < progress.completedBefore ? (await client.getSetProgress?.(id))?.previousHand ?? null : null;
  }
  if (hands.length !== progress.completedBefore) throw new Error("Previous hands are still loading");
  return hands;
}
