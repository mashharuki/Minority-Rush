import { createPublicClient, createWalletClient, custom, http, type Address, type EIP1193Provider } from "viem";
import { sepolia } from "viem/chains";

import { env } from "./env";
import { errorMessage } from "./types";
import type { Session } from "./session";

type InjectedProvider = EIP1193Provider & { isMetaMask?: boolean; providers?: InjectedProvider[] };
type WalletBrowser = Pick<Window, "addEventListener" | "removeEventListener" | "dispatchEvent" | "setTimeout" | "clearTimeout"> & {
  ethereum?: InjectedProvider;
};
type AnnouncedProvider = { info?: { rdns?: string }; provider?: EIP1193Provider };

/** Discover MetaMask by EIP-6963, with a fallback for browsers that only expose window.ethereum. */
function findMetaMask(browser: WalletBrowser): Promise<EIP1193Provider | undefined> {
  return new Promise((resolve) => {
    const finish = (provider?: EIP1193Provider) => {
      browser.clearTimeout(timer);
      browser.removeEventListener("eip6963:announceProvider", announce);
      resolve(provider);
    };
    const announce = (event: Event) => {
      const detail = (event as CustomEvent<AnnouncedProvider>).detail;
      if (detail?.info?.rdns === "io.metamask" && typeof detail.provider?.request === "function") finish(detail.provider);
    };
    const timer = browser.setTimeout(() => {
      const injected = browser.ethereum;
      const provider = injected?.providers?.find((wallet) => wallet.isMetaMask) ?? (injected?.isMetaMask ? injected : undefined);
      finish(provider);
    }, 250);
    browser.addEventListener("eip6963:announceProvider", announce);
    browser.dispatchEvent(new Event("eip6963:requestProvider"));
  });
}

/** Connects an injected wallet directly. The wallet approves and pays for Sepolia transactions. */
export async function connectInjectedSession(metaMaskOnly = false): Promise<Session> {
  const browser = window as WalletBrowser;
  const provider = metaMaskOnly ? await findMetaMask(browser) : browser.ethereum;
  if (!provider) {
    throw new Error(metaMaskOnly
      ? "MetaMask was not found. Install its browser extension or open this page in the MetaMask browser."
      : "No browser wallet was found.");
  }
  const [address] = await provider.request({ method: "eth_requestAccounts" });
  if (!address) throw new Error("No account selected");
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] });
  } catch (error) {
    console.error("connectInjectedSession: switching to Sepolia failed", errorMessage(error));
    throw new Error("Please switch your wallet to Sepolia");
  }
  return createWalletSession(address, provider);
}

/** EOA session for an injected wallet or a Privy embedded wallet on Sepolia. */
export function createWalletSession(address: Address, provider: EIP1193Provider): Session {
  const walletClient = createWalletClient({ account: address, chain: sepolia, transport: custom(provider) });
  const publicClient = createPublicClient({ chain: sepolia, transport: http(env.rpcUrl) });

  return {
    kind: "injected",
    account: address,
    owner: address,
    ownerWalletClient: walletClient,
    needsObserver: false,
    async send(calls, onStep) {
      for (const call of calls) {
        onStep("Confirm in your wallet");
        const hash = await walletClient.sendTransaction({ account: address, chain: sepolia, to: call.to, data: call.data });
        onStep("Waiting for Sepolia");
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") throw new Error(`Transaction reverted (${hash})`);
      }
    },
  };
}
