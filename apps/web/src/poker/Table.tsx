import { useCallback, useEffect, useState } from "react";

import { Disclaimer, ErrorBox } from "@/components";

import type { PokerClient } from "./client";
import { actionText, exchange, handNet, previousHandNote, rush, seatAt, SET_HANDS } from "./handSet";
import { legalActions } from "./rules";
import type { PokerAction } from "./types";
import { useHandSet } from "./useHandSet";
import { useTable } from "./useTable";

const LABEL: Record<PokerAction, string> = { check: "Check", bet: "Bet 1 RUSH", call: "Call 1 RUSH", fold: "Fold" };
const END_LABEL = { showdown: "Showdown", fold: "Fold", timeout: "Timeout" };

function Card({ value, caption }: { value: number | null; caption: string }) {
  return (
    <div className="p--seat">
      <div className={`p--card${value !== null ? " is--face" : ""}`} role="img" aria-label={value !== null ? `${caption}: ${value}` : `${caption}: hidden`}>
        <div className="p--cardInner">
          <div className="p--cardSide p--cardBack">?</div>
          <div className="p--cardSide p--cardFront">{value ?? ""}</div>
        </div>
      </div>
      <span className="p--seatLabel">{caption}</span>
    </div>
  );
}

type Props = {
  client: PokerClient;
  id: number;
  account: string;
  onLeave: (close: boolean) => void;
  onContinue: () => void;
  onFollow: (id: number) => void;
  transitionBusy: boolean;
  transitionStep: string | null;
  transitionError: string | null;
  onCancel: () => void;
  vsBot: boolean;
  onNormalTable: () => void;
};

export function TableScreen({
  client, id, account, onLeave, onContinue, onFollow, transitionBusy, transitionStep, transitionError, onCancel, vsBot, onNormalTable,
}: Props) {
  const ping = useCallback((tableId: number) => client.botPing!(tableId), [client]);
  const t = useTable(client, id, account, vsBot && client.botPing ? ping : undefined);
  const set = useHandSet(client, id, onFollow);
  const [botError, setBotError] = useState<string | null>(null);
  const waitingForBot = vsBot && !!set.progress?.agreedA && !set.progress.closed && !set.progress.nextTable;
  useEffect(() => {
    if (!waitingForBot || !client.botPing) return;
    let disposed = false;
    let pending = false;
    const request = async () => {
      if (pending || disposed) return;
      pending = true;
      try {
        const result = await ping(id);
        if (!disposed) setBotError(result.ok ? null : "The bot could not continue. Retrying…");
      } catch {
        if (!disposed) setBotError("The bot could not continue. Retrying…");
      } finally {
        pending = false;
      }
    };
    void request();
    const timer = setInterval(() => void request(), 10_000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [waitingForBot, client, ping, id]);
  const view = t.view;
  if (!view) {
    return (
      <div className="p--body">
        <p className="p--sub">Loading table</p>
        <ErrorBox message={t.error ?? set.error} />
        <button className="c--btn is--secondary" onClick={() => onLeave(false)}>Back to lobby</button>
      </div>
    );
  }

  const progress = set.progress;
  const hand = (progress?.completedBefore ?? 0) + 1;
  const net = handNet(view);
  const moves = exchange(view);
  const previous = set.previous.at(-1);
  const total = set.previous.reduce((sum, old) => sum + (handNet(old) ?? 0), net ?? 0);
  const complete = hand === SET_HANDS && net !== null;
  const finished = view.phase === "settled" || view.phase === "voided";
  const cancelled = view.phase === "cancelled";
  const agreed = view.mySeat === "A" ? progress?.agreedA : progress?.agreedB;
  const otherAgreed = view.mySeat === "A" ? progress?.agreedB : progress?.agreedA;
  const practice = client.mode === "demo";
  const opponent = practice || vsBot ? "the bot" : "the same opponent";
  const player = view.mySeat === "A" ? view.playerB : view.playerA;
  const opponentName = practice || vsBot ? "Bot" : player ? `${player.slice(0, 6)}…${player.slice(-4)}` : null;
  const myTurn = view.phase === "betting" && view.turn !== null && view.turn === view.mySeat;
  const canClaimTimeout = view.phase === "betting" && view.turn !== null && view.turn !== view.mySeat && t.secondsLeft === 0;
  const latestOpponent = view.history.findLastIndex((_, index) => seatAt(index) !== view.mySeat);
  const loadingSet = !set.ready && !set.error;
  const inviteUrl = `${window.location.origin}${window.location.pathname}?table=${id}`;
  const finalResult = total > 0 ? "You won the set" : total < 0 ? "You lost the set" : "Set drawn";
  const continueLabel = complete ? `Play another set with ${opponent}`
    : view.phase === "voided" ? `Retry hand ${hand} with ${opponent}` : `Hand ${hand + 1} with ${opponent}`;

  return (
    <div className="p--body p--table">
      <div className="p--row">
        <div>
          <h2 className="p--h">{progress ? `Hand ${hand} of ${SET_HANDS}` : `Table ${id}`}</h2>
          {opponentName && <p className="p--sub">vs {opponentName}</p>}
        </div>
        {progress && <span className="p--pot">Set {rush(total)}</span>}
      </div>

      {progress && hand === 1 && !finished && !cancelled && <p className="p--sub">Three hands. Highest total RUSH wins.</p>}

      {!finished && !cancelled && view.phase !== "open" && (
        <>
          <div className="p--felt">
            <Card value={t.opponentCard} caption="Opponent's card" />
            <div className="p--turn" role="status">
              {view.phase === "betting" && (
                <>
                  <span>{view.turn === null ? "Sending move" : myTurn ? "Your turn" : "Opponent's turn"}</span>
                  <span className={`p--timer${t.secondsLeft <= 10 ? " is--low" : ""}`}>{t.secondsLeft}s</span>
                  <span>Pot {view.contribA + view.contribB}</span>
                </>
              )}
              {view.phase === "ended" && <span>Settling hand</span>}
            </div>
            <Card value={null} caption="Your card" />
          </div>
          {view.mySeat && latestOpponent >= 0 &&
            <p className="p--latest" role="status">{actionText(view.history[latestOpponent]!, seatAt(latestOpponent), view.mySeat)}</p>}
        </>
      )}

      {view.phase === "betting" && (
        <div className="p--stack">
          {myTurn && loadingSet && <p className="p--sub" role="status">Loading set history</p>}
          {myTurn && previous && <p className="p--recall">{previousHandNote(previous, view)}</p>}
          <div className="p--actions">
            {legalActions(view.history).map((action) => (
              <button
                key={action}
                className={`c--btn${action === "fold" ? " is--secondary" : ""}`}
                type="button"
                disabled={!myTurn || !!t.busy || loadingSet}
                onClick={() => void t.act(action)}
              >
                {LABEL[action]}
              </button>
            ))}
          </div>
          {t.busy && <p className="p--busy" role="status">{t.busy}</p>}
        </div>
      )}

      {canClaimTimeout && (
        <button className="c--btn" type="button" onClick={() => void t.claimTimeout()}>
          Claim the win, opponent timed out
        </button>
      )}

      {view.phase === "open" && (
        <div className="p--stack">
          <p className="p--sub" role="status">{practice || vsBot ? "Waiting for the bot to sit down." : "Waiting for an opponent."}</p>
          {!practice && !vsBot && (
            <>
              <p className="p--sub">Send this link to a friend, or wait for an opponent from the lobby.</p>
              <input className="p--link" readOnly value={inviteUrl} onFocus={(e) => e.currentTarget.select()} aria-label="Invite link" />
            </>
          )}
          <button className="c--btn is--secondary" type="button" disabled={transitionBusy} onClick={onCancel}>Cancel table</button>
        </div>
      )}

      {view.phase === "ended" && (
        <div className="p--result" role="status">
          <strong>Settlement pending</strong>
          {view.endKind && <p>{END_LABEL[view.endKind]}</p>}
          {moves && <p>{moves}</p>}
        </div>
      )}
      {net !== null && (
        <div className="p--result" role="status">
          <strong>{complete ? finalResult : net > 0 ? "You won the hand" : "You lost the hand"}</strong>
          <p>Hand {rush(net)}{progress && ` · Set ${rush(total)}`}</p>
          {view.endKind && <p>{END_LABEL[view.endKind]}</p>}
          {moves && <p>{moves}</p>}
        </div>
      )}
      {complete && (
        <ol className="p--recap" aria-label="Set recap">
          {[...set.previous, view].map((played, i) => (
            <li key={played.id}><strong>Hand {i + 1} · {rush(handNet(played)!)}</strong><span>{exchange(played)}</span></li>
          ))}
        </ol>
      )}
      {view.phase === "voided" && (
        <div className="p--result" role="status">
          <strong>Hand void</strong>
          <p>A deposit was missing. Paid chips were returned and this hand does not count.</p>
          {moves && <p>{moves}</p>}
        </div>
      )}
      {finished && set.ready && !progress && <p className="p--sub">This Sepolia contract supports single hands.</p>}
      {cancelled && <p className="p--sub" role="status">Table cancelled. Any chips paid were returned.</p>}

      {(finished || cancelled) && (
        <div className="p--stack">
          {progress?.closed && !cancelled && <p className="p--sub" role="status">This set has ended.</p>}
          {finished && progress && !progress.closed && view.mySeat && (
            agreed ? <p className="p--sub" role="status">Waiting for {vsBot ? "the bot" : "your opponent"} to agree.</p> : (
              <>
                {otherAgreed && <p className="p--sub" role="status">Your opponent is ready to continue.</p>}
                <button className="c--btn" type="button" disabled={transitionBusy} onClick={onContinue}>{continueLabel}</button>
              </>
            )
          )}
          <button className="c--btn is--secondary" type="button" disabled={transitionBusy}
            onClick={() => onLeave(finished && !!progress && !progress.closed)}>
            Back to lobby
          </button>
        </div>
      )}
      {(view.phase === "betting" || view.phase === "ended") && (
        <button className="c--btn is--secondary" type="button" disabled={transitionBusy} onClick={practice ? onCancel : () => onLeave(false)}>Leave table</button>
      )}
      {transitionStep && <p className="p--busy" role="status">{transitionStep}</p>}
      <ErrorBox message={transitionError ?? set.error ?? t.error ?? (waitingForBot ? botError : null)} />
      {t.botProblem && view.phase === "open" && (
        <button className="c--btn" type="button" onClick={onNormalTable} disabled={transitionBusy}>Open a normal table</button>
      )}
      <Disclaimer />
    </div>
  );
}
