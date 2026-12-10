import type { OnStep, PokerClient } from "./client";
import { firstHand, nextHand, type SetProgress } from "./handSet";
import { legalActions, seatOnTurn } from "./rules";
import type { PokerAction, Seat, TablePhase, TableView } from "./types";

const START_BALANCE = 20;
const DEPOSIT = 2;
const TURN_MS = 45_000;

type DemoTable = {
  id: number;
  phase: TablePhase;
  history: PokerAction[];
  contribA: number;
  contribB: number;
  turnDeadlineMs: number;
  winner: Seat | null;
  endKind: TableView["endKind"];
  progress: SetProgress;
};

type StoredDemo = { balance: number; nextId: number; tables: DemoTable[] };
export type DemoOptions = { botDelayMs?: number; storage?: Storage };
const STORAGE_KEY = "blind-bluff:practice:v1";

function readDemo(storage?: Storage): StoredDemo {
  try {
    const saved = storage?.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as StoredDemo;
      if (Number.isFinite(parsed.balance) && Number.isInteger(parsed.nextId) && Array.isArray(parsed.tables)) return parsed;
    }
  } catch {
    // Practice still works when browser storage is unavailable.
  }
  return { balance: START_BALANCE, nextId: 1, tables: [] };
}

const randomCards = (): [number, number] => {
  const a = 1 + Math.floor(Math.random() * 13);
  let b = 1 + Math.floor(Math.random() * 12);
  if (b >= a) b += 1;
  return [a, b];
};

/** Offline simulation: the human always sits in seat A against a built-in bot in seat B. Nothing is encrypted. */
export function createDemoPokerClient(options: DemoOptions = {}): PokerClient {
  const botDelayMs = options.botDelayMs ?? 700;
  const saved = readDemo(options.storage);
  const tables = new Map(saved.tables.map((table) => [table.id, table]));
  // Cards are kept apart from the state that can be saved. Reloading an unfinished hand redeals it.
  const cards = new Map<number, [number, number]>();
  let { balance, nextId } = saved;

  const save = (): void => {
    try {
      options.storage?.setItem(STORAGE_KEY, JSON.stringify({ balance, nextId, tables: [...tables.values()] }));
    } catch {
      // In-memory play is still available.
    }
  };

  const deal = (t: DemoTable): void => {
    cards.set(t.id, randomCards());
    setTimeout(() => {
      if (t.phase !== "open") return;
      t.phase = "betting";
      t.turnDeadlineMs = Date.now() + TURN_MS;
      save();
    }, botDelayMs);
  };

  for (const t of tables.values()) {
    if (t.phase !== "open" && t.phase !== "betting") continue;
    Object.assign(t, { phase: "open", history: [], contribA: 1, contribB: 1, turnDeadlineMs: 0 });
    // Resume the current attempt on connect, without another deposit.
  }

  const get = (id: number): DemoTable => {
    const t = tables.get(id);
    if (!t) throw new Error("Unknown table");
    return t;
  };

  /** Ends the hand and pays out like the contract: unused deposit back, the winner takes everything put in. */
  const finish = (t: DemoTable, loser: Seat | null, endKind: TableView["endKind"]): void => {
    const [cardA, cardB] = cards.get(t.id)!;
    const winner: Seat = loser ? (loser === "A" ? "B" : "A") : cardA > cardB ? "A" : "B";
    t.winner = winner;
    t.endKind = endKind;
    t.phase = "settled";
    t.turnDeadlineMs = 0;
    cards.delete(t.id);
    balance += DEPOSIT - t.contribA + (winner === "A" ? t.contribA + t.contribB : 0);
    save();
  };

  const apply = (t: DemoTable, seat: Seat, action: PokerAction): void => {
    t.history.push(action);
    const adds = action === "bet" || action === "call" ? 1 : 0;
    if (seat === "A") t.contribA += adds;
    else t.contribB += adds;
    if (action === "fold") return finish(t, seat, "fold");
    if (seatOnTurn(t.history) === null) return finish(t, null, "showdown");
    t.turnDeadlineMs = Date.now() + TURN_MS;
    save();
    if (seatOnTurn(t.history) === "B") setTimeout(() => botMove(t), botDelayMs);
  };

  /** The bot sees the human's card (rule of the game) and bets more often against low cards. */
  const botMove = (t: DemoTable): void => {
    if (t.phase !== "betting" || seatOnTurn(t.history) !== "B") return;
    const legal = legalActions(t.history);
    const strong = cards.get(t.id)![0] <= 6 || Math.random() < 0.15;
    const pick = (aggressive: PokerAction, passive: PokerAction): PokerAction => (strong ? aggressive : passive);
    const action = legal.includes("bet") ? pick("bet", "check") : pick("call", "fold");
    apply(t, "B", action);
  };

  const view = (t: DemoTable): TableView => ({
    id: t.id,
    phase: t.phase,
    playerA: "0xDemoYou",
    playerB: t.phase === "open" || t.phase === "cancelled" ? null : "0xDemoBot",
    mySeat: "A",
    turn: t.phase === "betting" ? seatOnTurn(t.history) : null,
    turnDeadlineMs: t.turnDeadlineMs,
    history: [...t.history],
    contribA: t.contribA,
    contribB: t.contribB,
    fundsConfirmed: t.phase !== "open",
    winner: t.winner,
    endKind: t.endKind,
  });

  const open = (progress: SetProgress): DemoTable => {
    if (balance < DEPOSIT) throw new Error("Not enough chips");
    balance -= DEPOSIT;
    const t: DemoTable = {
      id: nextId++,
      phase: "open",
      history: [],
      contribA: 1,
      contribB: 1,
      turnDeadlineMs: 0,
      winner: null,
      endKind: null,
      progress,
    };
    tables.set(t.id, t);
    deal(t);
    return t;
  };

  return {
    mode: "demo",
    async connect() {
      for (const t of tables.values()) {
        if (t.phase === "open" && !cards.has(t.id)) deal(t);
      }
      return "0xDemoYou";
    },
    async onboard(_onStep: OnStep) {
      return;
    },
    async readBalance() {
      return balance;
    },
    async createTable(_opponent, _onStep) {
      const t = open(firstHand());
      save();
      return t.id;
    },
    async getSetProgress(id) {
      return { ...get(id).progress };
    },
    async continueSet(id) {
      const t = get(id);
      if (t.progress.nextTable !== null) return;
      if (t.phase !== "settled" || t.progress.closed) throw new Error("This set cannot continue");
      t.progress.nextTable = open(nextHand(view(t), t.progress)).id;
      save();
    },
    async closeSet(id) {
      get(id).progress.closed = true;
      save();
    },
    async joinTable() {
      throw new Error("Demo tables are played against the built-in bot");
    },
    async cancelTable(id) {
      const t = get(id);
      if (t.phase !== "open" && t.phase !== "betting") throw new Error("Hand has already finished");
      t.phase = "cancelled";
      cards.delete(id);
      balance += DEPOSIT;
      save();
    },
    async act(id, action) {
      const t = get(id);
      if (t.phase !== "betting" || seatOnTurn(t.history) !== "A") throw new Error("Not your turn");
      if (!legalActions(t.history).includes(action)) throw new Error("Illegal action");
      apply(t, "A", action);
    },
    async claimTimeout(id) {
      const t = get(id);
      if (t.phase !== "betting" || Date.now() <= t.turnDeadlineMs) throw new Error("Deadline not reached");
      finish(t, seatOnTurn(t.history), "timeout");
    },
    async getTable(id) {
      return view(get(id));
    },
    async listOpenTables() {
      return [];
    },
    async revealOpponentCard(id) {
      const t = get(id);
      const dealCards = cards.get(t.id);
      if (t.phase === "open" || !dealCards) throw new Error("Card unavailable");
      return dealCards[1];
    },
    async settleIfReady() {
      return;
    },
    async chainNowMs() {
      return Date.now();
    },
  };
}
