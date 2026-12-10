import { afterEach, describe, expect, it, vi } from "vitest";

import { connectInjectedSession } from "./injectedSession";

const META_ADDRESS = "0x1111111111111111111111111111111111111111";
const OTHER_ADDRESS = "0x2222222222222222222222222222222222222222";

function provider(address: string, isMetaMask = false) {
  return {
    isMetaMask,
    request: vi.fn(async ({ method }: { method: string }) => {
      if (method === "eth_requestAccounts") return [address];
      if (method === "wallet_switchEthereumChain") return null;
      throw new Error(`Unexpected wallet request: ${method}`);
    }),
  };
}

function browserWith(ethereum: ReturnType<typeof provider>) {
  const browser = Object.assign(new EventTarget(), { ethereum, setTimeout, clearTimeout });
  vi.stubGlobal("window", browser);
  return browser;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("direct wallet connection", () => {
  it("uses the announced MetaMask provider and leaves other injected wallets alone", async () => {
    const other = provider(OTHER_ADDRESS, true);
    const metaMask = provider(META_ADDRESS);
    const browser = browserWith(other);
    browser.addEventListener("eip6963:requestProvider", () => {
      for (const [rdns, wallet] of [["com.other", other], ["io.metamask", metaMask]] as const) {
        browser.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { info: { rdns }, provider: wallet } }));
      }
    });

    const session = await connectInjectedSession(true);

    expect(session).toMatchObject({ kind: "injected", account: META_ADDRESS, owner: META_ADDRESS, needsObserver: false });
    expect(metaMask.request.mock.calls.map(([body]) => body)).toEqual([
      { method: "eth_requestAccounts" },
      { method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] },
    ]);
    expect(other.request).not.toHaveBeenCalled();
  });

  it("accepts legacy MetaMask through window.ethereum when it does not announce itself", async () => {
    vi.useFakeTimers();
    browserWith(provider(META_ADDRESS, true));

    const connection = connectInjectedSession(true);
    await vi.advanceTimersByTimeAsync(250);

    expect((await connection).account).toBe(META_ADDRESS);
  });

  it("shows that MetaMask is missing rather than connecting a different browser wallet", async () => {
    vi.useFakeTimers();
    const other = provider(OTHER_ADDRESS);
    browserWith(other);

    const result = expect(connectInjectedSession(true)).rejects.toThrow("MetaMask was not found");
    await vi.advanceTimersByTimeAsync(250);
    await result;
    expect(other.request).not.toHaveBeenCalled();
  });
});
