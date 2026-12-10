import { connectPrivySession } from "@/lib/aaSession";
import { isAaEnabled, isPokerDeployed } from "@/lib/env";
import { connectInjectedSession } from "@/lib/injectedSession";

import type { PokerClient } from "./client";
import { createDemoPokerClient } from "./demoPokerClient";
import { createLivePokerClient } from "./livePokerClient";

export type LoginKind = "email" | "wallet" | "metamask";

function practiceStorage(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

/** Practice runs locally. Sepolia uses a gasless smart account when configured, or an injected wallet. */
export function createPokerClient(kind: LoginKind, practice = false): PokerClient {
  if (practice || !isPokerDeployed) return createDemoPokerClient({ storage: practiceStorage() });
  if (kind === "metamask") return createLivePokerClient(() => connectInjectedSession(true));
  if (!isAaEnabled) return createLivePokerClient(() => connectInjectedSession());
  return createLivePokerClient(() => connectPrivySession(kind));
}

export type { PokerClient } from "./client";
