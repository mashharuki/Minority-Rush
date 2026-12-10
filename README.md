# Blind Bluff

> Your card is shown to your opponent and hidden from you. Read their bets, not your hand.

Heads-up Indian poker on the **Zama Protocol (FHEVM)**. Each player's card is encrypted on-chain and readable by the
**opponent only**; nobody sees their own card, and validators and other observers see neither. A showdown publishes
a single bit (who won), never a card. The bot is an opponent like any other: it sees your card, never its own. Built for the Zama Developer Program Season 5 "Confidential Gaming" track.

> **This project is not audited, endorsed or operated by Zama. Use at your own risk.**

## Why it needs FHE

If the cards were plain on-chain state, anyone could read both hands and the game would be over. A trusted dealer
server would work, but then the dealer can peek, leak or cheat. Here the deal, the comparison and the payout run on
encrypted values and no party, including the bot's operator, can read the bot's own card.

## How to play

- One hand per table. A set is three settled hands against the same opponent. The higher combined net RUSH wins
  the set. Each hand takes a fresh 2 RUSH deposit (ante 1 + one possible bet of 1), and unused chips come back.
- A random card from 1 to 13 is dealt to each seat, both different. You see **your opponent's** card, not yours.
- Betting is Kuhn-style, no raises: the first player checks or bets; facing a bet you call or fold; if the first
  player checks, the second may check (showdown) or bet, and then the first calls or folds.
- A fold or a timeout (45 s per move) ends the hand and the other player wins. Otherwise the higher card wins the pot.
- Play a friend by sharing the first table link, take an open table from the lobby, or start a practice set with the bot.
  After a hand, both players choose to continue. The next hand opens in both browsers, with no new invitation.
- At your decision in hand two or three, the game recalls the previous hand's public actions. When the set ends,
  the recap shows each hand's action sequence and net RUSH. You can leave or play another set with a fresh score.
  Voided and cancelled attempts do not count. Leaving an active Sepolia hand leaves its normal turn timer running.

**Public:** player addresses, betting history, timing, who won, whether deposits were paid, and set agreements and table links.
**Private:** both cards. **Not a privacy feature:** chip balances. They are encrypted in storage, but every amount the
game moves follows from the public record (2 RUSH deposit, a payout of 0 to 4, public faucet and mint amounts), so a
balance can be recomputed. Details: [docs/privacy-summary.md](docs/privacy-summary.md).

## Layout

| Path | What |
| --- | --- |
| `packages/contracts` | Hardhat 2 + FHEVM. `RushChip` (ERC-7984 chip + faucet + owner mint), `IndianPokerGame` |
| `apps/web` | Vite + React mobile-first UI (viem + `@zama-fhe/sdk`, Privy login, ERC-4337 smart account), offline demo mode |
| `apps/sponsor-api` | Vercel function: Privy-authenticated, validated JSON-RPC proxy to Pimlico (gas sponsorship) |
| `apps/bot-api` | Vercel function: advances the bot one step per call (decrypts the opponent's card, bets) |
| `docs/` | Deployment guide, privacy summary, gate result, design and plan |

## Architecture

```mermaid
flowchart LR
  Web["Web app<br/>encrypt / decrypt in the browser"] -->|"UserOps"| Sponsor["sponsor-api<br/>Privy auth, call allowlist"]
  Sponsor --> Pimlico["Pimlico bundler + paymaster"]
  Pimlico --> Game["IndianPokerGame + RushChip<br/>Sepolia, FHEVM"]
  Web -->|"reads, ping"| Game
  Web -->|"POST /api/bot"| Bot["bot-api<br/>seat B, own key"]
  Bot --> Game
  Game -.->|"ACL: card A to seat B,<br/>card B to seat A"| KMS["Zama relayer / KMS"]
  Web -.->|"user decrypt: opponent card"| KMS
```

- **Deal:** the second player's `joinTable` draws two distinct cards with `FHE.randEuint64` and grants each card to
  the *other* seat through the ACL. Cards are never made publicly decryptable.
- **Settlement:** a showdown computes `FHE.gt(cardA, cardB)` and makes only that bit publicly decryptable. Anyone
  submits the decryption proof; `FHE.checkSignatures` verifies it. Deposits are confirmed in the background.
- **Sets:** the existing game contract records each player's agreement against the completed table. The second
  agreement opens and seats both players at one reserved table in a single transaction using the usual deposit
  and deal code. Either player can close a set while waiting. Each browser follows the shared table link and
  rebuilds the score from settled tables, so reloading or receiving a duplicate response cannot add a payout
  again. Voids carry forward the same hand number and the last settled hand in that set.
- **Gasless play:** the Privy wallet owns an ERC-4337 smart account; `apps/sponsor-api` validates every call before
  forwarding it to Pimlico. The Pimlico key never reaches the browser.
- **Bot:** a table reserved for the bot's address. The browser pings `apps/bot-api`, which decrypts the human's card
  (the rule gives the opponent that view) and acts. The bot's own card is hidden from the bot and from its operator.

## Run it

Prerequisites: [bun](https://bun.sh) and Node.js 20 or newer.

```bash
bun install
(cd packages/contracts && bun run test)  # contract tests on mock FHEVM
(cd apps/web && bun run dev)             # local web app
```

Open [Blind Bluff locally](http://localhost:5173/blind-bluff). Use [Practice](http://localhost:5173/blind-bluff?practice=1)
to play the built-in bot with no wallet. `VITE_DEMO_MODE=true` also forces practice. Practice runs in the browser
and the cards are simulated. On refresh, the tab keeps settled results and redeals an unfinished hand at the
same hand number without charging another deposit. Card values stay in memory.

**Local end-to-end hand** (two terminals):

```bash
cd packages/contracts && bunx hardhat node
cd packages/contracts && bun run smoke:poker:local   # expects "OK: full hand verified"
```

**Sepolia:** see [docs/deployment.md](docs/deployment.md) for keys, deploy, smoke test, web, sponsor and bot setup.
The live web client needs `apps/web/src/contracts/deployment.sepolia.json` with non-zero addresses (`deploy:sepolia`
writes it). Without the Privy values you can play with an injected wallet that has Sepolia ETH.
Three-hand Sepolia play needs the version of `IndianPokerGame` with `getSetProgress` and the
matching sponsor allowlist and bot API if enabled. Older poker deployments can still play individual hands.

### Measured on Sepolia

One full hand between two accounts (`bun run smoke:poker:sepolia`): `joinTable` with the deal 11.7 s, opponent-card
decrypt 3-7 s, one betting move about 12 s, result decrypt plus `finalizeShowdown` 13.0 s. Full table in
[docs/season5-gate-result.md](docs/season5-gate-result.md).

## Two-hand playtest

1. Give a first-time player the practice link on a phone, or join their table as the opponent on a set-capable
   deployment. Explain the card visibility and set scoring. Let them choose their actions without suggesting a play.
2. If you are the opponent and they check, bet on both hands. When they make their second-hand decision, ask
   “What did you look at to make that decision?” If the bot checks back and ends the hand, ask about the
   decision the player already made in hand two.
3. Record their answer before pointing anything out. Look for whether they can name a specific first-hand action
   and explain how it informed their second-hand choice, regardless of what they chose or who won.

## PWA cache policy

Only the app shell and fonts are cached (`apps/web/src/sw.ts`). Ethereum RPC, relayer/KMS, wallet traffic and every
non-GET request go straight to the network. Live play requires a connection. An already loaded practice session
runs locally.
