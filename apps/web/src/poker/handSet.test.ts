import { expect, it } from "vitest";

import { exchange, handNet, previousHandNote } from "./handSet";
import type { TableView } from "./types";

const hand: TableView = {
  id: 1, phase: "settled", playerA: "0xYou", playerB: "0xOther", mySeat: "A",
  history: ["check", "bet", "fold"], winner: "B", endKind: "fold",
  contribA: 1, contribB: 2, fundsConfirmed: true, turn: null, turnDeadlineMs: 0,
};

it("uses the seat on each hand to describe a repeated pattern or fall back to the actual exchange", () => {
  const response = { ...hand, id: 2, phase: "betting", history: ["check", "bet"] } satisfies TableView;
  expect(previousHandNote(hand, response)).toBe("Last hand, your opponent also bet after you checked. You folded.");
  expect(previousHandNote(hand, { ...response, mySeat: "B" })).toBe("Last hand: You checked. Your opponent bet 1 RUSH. You folded.");
  expect(previousHandNote({ ...hand, mySeat: "B" }, response)).toBe("Last hand: Your opponent checked. You bet 1 RUSH. Your opponent folded.");
  expect(previousHandNote(hand, { ...response, history: ["bet"] })).not.toContain("also");
});

it("only scores paid hands and reports the timed-out player from the viewer's seat", () => {
  const timeout = { ...hand, endKind: "timeout", history: ["check", "bet"] } satisfies TableView;
  expect(exchange(timeout)).toBe("You checked. Your opponent bet 1 RUSH. You ran out of time.");
  expect(exchange({ ...timeout, mySeat: "B" })).toContain("Your opponent ran out of time.");
  expect(handNet(hand)).toBe(-1);
  expect(handNet({ ...hand, mySeat: "B" })).toBe(1);
  for (const phase of ["open", "betting", "ended", "voided", "cancelled"] as const) {
    expect(handNet({ ...hand, phase })).toBeNull();
  }
  expect(handNet({ ...hand, fundsConfirmed: false })).toBeNull();
});
