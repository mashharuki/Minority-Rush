import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeAbiParameters, keccak256, type EIP1193Provider, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { connectPrivySession } from "./aaSession";
import { GAME_KEY_MESSAGE } from "./gameKey";
import { privyBridge } from "./privyBridge";

vi.mock("./env", () => ({
  env: { rpcUrl: "https://rpc.example", sponsorApiUrl: "https://sponsor.example" },
}));

vi.mock("./privyBridge", () => ({ privyBridge: { login: vi.fn() } }));

const WALLET = "0x1111111111111111111111111111111111111111";
const SMART_ACCOUNT = "0x2222222222222222222222222222222222222222";
const SIGNATURE: Hex = `0x${"ab".repeat(65)}`;

describe("connectPrivySession", () => {
  const request = vi.fn(async ({ method }: { method: string }) => {
    if (method === "personal_sign") return SIGNATURE;
    if (method === "eth_accounts" || method === "eth_requestAccounts") return [];
    throw new Error(`Unexpected wallet request: ${method}`);
  });
  const rpc = vi.fn(async (_url: string, init: RequestInit) => {
    const { id, method } = JSON.parse(String(init.body)) as { id: number; method: string };
    if (method === "eth_accounts" || method === "eth_requestAccounts") {
      return Response.json({ jsonrpc: "2.0", id, result: [] });
    }
    if (method !== "eth_call") throw new Error(`Unexpected RPC request: ${method}`);
    return Response.json({
      jsonrpc: "2.0", id, result: encodeAbiParameters([{ type: "address" }], [SMART_ACCOUNT]),
    });
  });

  function loginWith(isEmbedded: boolean) {
    const provider: EIP1193Provider = {
      request: request as EIP1193Provider["request"],
      on: vi.fn(),
      removeListener: vi.fn(),
    };
    vi.mocked(privyBridge.login).mockResolvedValue({ address: WALLET, isEmbedded, provider });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    const storage = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: storage.set.bind(storage) } });
    vi.stubGlobal("fetch", rpc);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("uses the derived game signer for MetaMask without asking the public RPC for accounts", async () => {
    loginWith(false);
    const owner = privateKeyToAccount(keccak256(SIGNATURE)).address;
    const first = await connectPrivySession("wallet");
    const second = await connectPrivySession("wallet");

    expect(first).toMatchObject({ account: SMART_ACCOUNT, owner, needsObserver: true });
    expect(first.ownerWalletClient.account?.address).toBe(owner);
    expect(second.account).toBe(first.account);
    expect(second.owner).toBe(owner);
    expect(request.mock.calls.map(([payload]) => payload)).toEqual([{
      method: "personal_sign",
      params: [`0x${Buffer.from(GAME_KEY_MESSAGE).toString("hex")}`, WALLET],
    }]);
    const calls = rpc.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
    expect(calls.map((call) => call.method)).toEqual(["eth_call", "eth_call"]);
    expect(calls.every((call) => call.params[0].data.toLowerCase().includes(owner.slice(2).toLowerCase()))).toBe(true);
  });

  it("uses the known Privy embedded wallet address without requesting accounts again", async () => {
    loginWith(true);
    const session = await connectPrivySession("email");

    expect(session).toMatchObject({ account: SMART_ACCOUNT, owner: WALLET, needsObserver: true });
    expect(session.ownerWalletClient.account?.address).toBe(WALLET);
    expect(request).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
