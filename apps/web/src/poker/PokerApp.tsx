import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AppBar, Disclaimer, ErrorBox, OfflineBanner, StatusBar, UpdateBanner } from "@/components";
import { env, isAaEnabled } from "@/lib/env";
import { usePwa } from "@/lib/pwa";
import { errorMessage } from "@/lib/types";

import { createPokerClient, type LoginKind } from "./index";
import { resolveTableEntry } from "./entry";
import { LobbyScreen } from "./Lobby";
import { TableScreen } from "./Table";

type Screen = "login" | "setup" | "lobby" | "table";
const LOBBY_POLL_MS = 4000;
export const APP_NAME = "Blind Bluff";

const inviteTable = (): number | null => {
  const raw = new URLSearchParams(window.location.search).get("table");
  const n = raw === null ? NaN : Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

/** Keeps the open table in the address bar so a reload resumes the hand instead of losing it. */
const rememberTable = (id: number | null, isBot = false): void => {
  const url = new URL(window.location.href);
  url.searchParams.delete("table");
  url.searchParams.delete("bot");
  if (id !== null) url.searchParams.set("table", String(id));
  if (isBot) url.searchParams.set("bot", "1");
  window.history.replaceState(null, "", url);
};

export default function PokerApp({ practice, onUsePrivy }: { practice: boolean; onUsePrivy: (enabled: boolean) => void }) {
  const canUsePrivy = isAaEnabled && !practice;
  const clients = useMemo(() => {
    const wallet = createPokerClient("wallet", practice);
    if (wallet.mode === "demo") return { wallet, email: wallet, metamask: wallet };
    return { wallet, email: createPokerClient("email"), metamask: createPokerClient("metamask") };
  }, [practice]);
  const [kind, setKind] = useState<LoginKind>("wallet");
  const client = clients[kind];
  const pwa = usePwa();
  const [screen, setScreen] = useState<Screen>("login");
  const [address, setAddress] = useState<string | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [openTables, setOpenTables] = useState<number[]>([]);
  const [tableId, setTableId] = useState<number | null>(null);
  const [isVsBot, setIsVsBot] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const working = useRef(false);
  const run = useCallback(async (work: () => Promise<void>): Promise<void> => {
    if (working.current) return;
    working.current = true;
    setIsBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      console.error("action failed", errorMessage(e));
      setError(errorMessage(e));
    } finally {
      working.current = false;
      setIsBusy(false);
      setStep(null);
    }
  }, []);

  const connect = (next: LoginKind) =>
    run(async () => {
      setKind(next);
      const chosen = clients[next];
      onUsePrivy(canUsePrivy && next !== "metamask");
      setAddress(await chosen.connect());
      // No separate onboarding transaction: faucet, operator approval and observer ride along with the first
      // createTable / joinTable as ONE user operation (see livePokerClient).
      setScreen("setup");
      const invited = inviteTable();
      if (invited !== null) {
        const isBot = new URLSearchParams(window.location.search).get("bot") === "1";
        if ((await resolveTableEntry(chosen, invited)) === "join") {
          setStep("Taking your seat");
          await chosen.joinTable(invited, setStep);
        }
        rememberTable(invited, isBot);
        setIsVsBot(isBot);
        setTableId(invited);
        setScreen("table");
        return;
      }
      setScreen("lobby");
    });

  const refreshLobby = useCallback(async () => {
    try {
      setOpenTables(await client.listOpenTables());
    } catch (e) {
      console.error("refresh lobby failed", errorMessage(e));
    }
  }, [client]);

  useEffect(() => {
    if (screen !== "lobby") return;
    void refreshLobby();
    const timer = setInterval(() => void refreshLobby(), LOBBY_POLL_MS);
    return () => clearInterval(timer);
  }, [screen, refreshLobby]);

  const canPlayBot = client.mode === "demo" || (env.botAddress !== "" && env.botApiUrl !== "");

  const create = () =>
    run(async () => {
      setStep("Opening a table");
      const id = await client.createTable(null, setStep);
      setIsVsBot(false);
      rememberTable(id);
      setTableId(id);
      setScreen("table");
    });

  /** Demo: the built-in bot sits down by itself. Live: a table reserved for the bot's address, driven by its API. */
  const playBot = () =>
    run(async () => {
      setStep("Opening a table");
      const isLiveBot = client.mode === "live";
      const id = await client.createTable(isLiveBot ? env.botAddress : null, setStep);
      setIsVsBot(isLiveBot);
      rememberTable(id, isLiveBot);
      setTableId(id);
      setScreen("table");
    });

  /** The bot refused the table: take it down and open a normal one. */
  const normalTable = () =>
    run(async () => {
      if (tableId !== null) await client.cancelTable(tableId, setStep);
      setStep("Opening a table");
      const id = await client.createTable(null, setStep);
      setIsVsBot(false);
      rememberTable(id);
      setTableId(id);
    });

  const join = (id: number) =>
    run(async () => {
      setStep("Taking your seat");
      await client.joinTable(id, setStep);
      setIsVsBot(false);
      rememberTable(id);
      setTableId(id);
      setScreen("table");
    });

  const showBalance = () =>
    run(async () => {
      setStep("Decrypting your balance");
      setBalance(await client.readBalance());
    });

  const leave = () => {
    rememberTable(null);
    setTableId(null);
    setBalance(null);
    setScreen("lobby");
  };

  const follow = useCallback((id: number) => {
    rememberTable(id, isVsBot);
    setTableId(id);
    setError(null);
  }, [isVsBot]);

  const exitSet = (close: boolean) => run(async () => {
    if (close && tableId !== null && client.closeSet) {
      setStep("Leaving the set");
      await client.closeSet(tableId, setStep);
    }
    leave();
  });

  const continueSet = () => run(async () => {
    if (tableId === null || !client.continueSet) return;
    setStep("Sending your agreement");
    await client.continueSet(tableId, setStep);
  });

  const cancel = () =>
    run(async () => {
      if (tableId !== null) await client.cancelTable(tableId, setStep);
      leave();
    });

  const shortAddress = address ? `${address.slice(0, 6)}…${address.slice(-4)}` : "";

  return (
    <main className="c--canvas">
      <section className="c--phoneStage" aria-label={APP_NAME}>
        <div className="c--phone">
          <OfflineBanner isOffline={pwa.isOffline} />
          <UpdateBanner hasUpdate={pwa.hasUpdate && !pwa.isOffline} isLocked={isBusy} onUpdate={() => void pwa.applyUpdate()} />
          <section className="c--screen is--active">
            <StatusBar />
            <AppBar right={<span className="c--barNote">{client.mode === "demo" ? "Practice" : "Sepolia"}{address && client.mode === "live" ? ` · ${shortAddress}` : ""}</span>} />

            {screen === "login" && (
              <div className="p--body">
                <div>
                  <h2 className="p--h">{APP_NAME}</h2>
                  <p className="p--sub">
                    Heads-up poker where your card is shown to your opponent and hidden from you. Read their bets, not your hand.
                  </p>
                </div>
                <div className="p--stack">
                  {client.mode === "demo" ? (
                    <>
                      <button className="c--btn" type="button" onClick={() => void connect("wallet")} disabled={isBusy}>Play the demo</button>
                      <p className="p--sub">Offline practice with a built-in bot. Nothing is encrypted.</p>
                    </>
                  ) : (
                    <>
                      <button className="c--btn" type="button" onClick={() => void connect("metamask")} disabled={isBusy}>Connect MetaMask</button>
                      <p className="p--sub">Play directly from your MetaMask address. Transactions use Sepolia ETH.</p>
                      {canUsePrivy ? (
                        <>
                          <button className="c--btn is--secondary" type="button" onClick={() => void connect("email")} disabled={isBusy}>Play with email (Privy)</button>
                          <button className="c--btn is--secondary" type="button" onClick={() => void connect("wallet")} disabled={isBusy}>Use a wallet with Privy</button>
                          <p className="p--sub">Privy sponsors gas and uses a separate game wallet.</p>
                        </>
                      ) : (
                        <button className="c--btn is--secondary" type="button" onClick={() => void connect("wallet")} disabled={isBusy}>Use another browser wallet</button>
                      )}
                      <a href="?practice=1">Practice against the bot</a>
                    </>
                  )}
                </div>
                <ErrorBox message={error} />
                <Disclaimer />
              </div>
            )}

            {screen === "setup" && (
              <div className="p--body">
                <h2 className="p--h">Getting your player ready</h2>
                <p className="p--sub" role="status">
                  {step ?? "Almost there"}
                </p>
                <ErrorBox message={error} />
                {error && (
                  <>
                    <button className="c--btn" type="button" onClick={() => void connect(kind)} disabled={isBusy}>
                      Try again
                    </button>
                    <button
                      className="c--btn is--secondary"
                      type="button"
                      onClick={() => {
                        rememberTable(null);
                        setError(null);
                        setScreen("lobby");
                      }}
                    >
                      Back to lobby
                    </button>
                  </>
                )}
              </div>
            )}

            {screen === "lobby" && (
              <LobbyScreen
                balance={balance}
                openTables={openTables}
                isBusy={isBusy}
                error={error}
                canPlayBot={canPlayBot}
                isPractice={client.mode === "demo"}
                onShowBalance={() => void showBalance()}
                onPlayBot={() => void playBot()}
                onCreate={() => void create()}
                onJoin={(id) => void join(id)}
              />
            )}

            {screen === "table" && tableId !== null && address !== null && (
              <TableScreen
                key={`${address}:${tableId}`}
                client={client}
                id={tableId}
                account={address}
                onLeave={(close) => void exitSet(close)}
                onContinue={() => void continueSet()}
                onFollow={follow}
                transitionBusy={isBusy}
                transitionStep={step}
                transitionError={error}
                onCancel={() => void cancel()}
                vsBot={isVsBot}
                onNormalTable={() => void normalTable()}
              />
            )}
          </section>
        </div>
      </section>
    </main>
  );
}
