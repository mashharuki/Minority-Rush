import { describe, expect, it, vi } from "vitest";

import { createDemoPokerClient } from "./demoPokerClient";
import { handNet, previousHandNote, readPreviousHands } from "./handSet";
import { legalActions } from "./rules";

const noop = (): void => undefined;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe("createDemoPokerClient", () => {
  it("should play a full hand against the built-in bot when running offline", async () => {
    const client = createDemoPokerClient({ botDelayMs: 0 });
    await client.connect();
    await client.onboard(noop);
    const before = await client.readBalance();
    const id = await client.createTable(null, noop);
    await sleep(5);
    expect((await client.getTable(id)).phase).toBe("betting");

    for (let i = 0; i < 6; i++) {
      const view = await client.getTable(id);
      if (view.phase !== "betting") break;
      if (view.turn === view.mySeat) await client.act(id, legalActions(view.history)[0] ?? "check", noop);
      await sleep(5);
    }
    const end = await client.getTable(id);
    expect(end.phase).toBe("settled");
    expect(end.winner).not.toBeNull();
    const after = await client.readBalance();
    expect(Math.abs(after - before)).toBeLessThanOrEqual(2);
  });

  it("should reveal the same opponent card every time when asked repeatedly", async () => {
    const client = createDemoPokerClient({ botDelayMs: 0 });
    await client.connect();
    await client.onboard(noop);
    const id = await client.createTable(null, noop);
    await sleep(5);
    const first = await client.revealOpponentCard(id);
    expect(first).toBeGreaterThanOrEqual(1);
    expect(first).toBeLessThanOrEqual(13);
    expect(await client.revealOpponentCard(id)).toBe(first);
  });

  it("should return an empty open list when no table is open", async () => {
    const client = createDemoPokerClient({ botDelayMs: 0 });
    await client.connect();
    expect(await client.listOpenTables()).toEqual([]);
  });
});

describe("practice sets", () => {
  it("keeps settled results after reload, redeals the same unfinished hand and starts a fresh set after three", async () => {
    vi.useFakeTimers();
    const random = vi.spyOn(Math, "random").mockReturnValue(0.1);
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => { memory.set(key, value); },
    } as Storage;
    try {
      let client = createDemoPokerClient({ botDelayMs: 1, storage });
      await client.connect();
      const first = await client.createTable(null, noop);
      const checkBet = async (id: number) => {
        await vi.advanceTimersByTimeAsync(1);
        await client.act(id, "check", noop);
        await vi.advanceTimersByTimeAsync(1);
        return client.getTable(id);
      };
      expect((await client.getSetProgress!(first))?.previousHand).toBeNull();
      await checkBet(first);
      await client.act(first, "fold", noop);
      await Promise.all([client.continueSet!(first, noop), client.continueSet!(first, noop)]);
      const second = (await client.getSetProgress!(first))!.nextTable!;
      const view = await checkBet(second);
      const previous = await readPreviousHands(client, (await client.getSetProgress!(second))!);
      expect(previousHandNote(previous[0]!, view)).toBe("Last hand, your opponent also bet after you checked. You folded.");
      expect(handNet(previous[0]!)).toBe(-1);

      expect([...memory.values()].join()).not.toMatch(/cardA|cardB|opponentCard/i);
      const before = await client.readBalance();
      client = createDemoPokerClient({ botDelayMs: 1, storage });
      await client.connect();
      expect(await client.readBalance()).toBe(before);
      expect((await client.getSetProgress!(second))?.completedBefore).toBe(1);
      expect((await client.getTable(second)).history).toEqual([]);
      await checkBet(second);
      await client.act(second, "fold", noop);
      await client.continueSet!(second, noop);
      const third = (await client.getSetProgress!(second))!.nextTable!;
      await checkBet(third);
      await client.act(third, "call", noop);
      const hands = await readPreviousHands(client, (await client.getSetProgress!(third))!);
      expect([...hands, await client.getTable(third)].map(handNet)).toEqual([-1, -1, -2]);
      await client.continueSet!(third, noop);
      const restart = (await client.getSetProgress!(third))!.nextTable!;
      expect((await client.getSetProgress!(restart))?.completedBefore).toBe(0);
      expect(await readPreviousHands(client, (await client.getSetProgress!(restart))!)).toEqual([]);
    } finally {
      random.mockRestore();
      vi.useRealTimers();
    }
  });
});
