// Player-bot relay (GM-relayed transport).
//
// A non-GM client's "Ask the Table" request is sent to the GM over the module socket; the
// (primary) GM generates the answer with the players-only bot (player-scoped RAG + LLM; see
// answer.ts) and posts it as a public ChatMessage, which Foundry mirrors to every client. Players
// never call the provider or noodlr-memory themselves, and privilege is enforced at the access
// layer (not by trusting a prompt to detect the user's role). Privileged checks escalate to the
// GM-side adjudicator (adjudication.ts).
//
// Identity comes from the socket, never the payload: Foundry's server appends the authenticated
// sender's user id to every module socket message, and that is the only `userId` / `userName` the
// GM client acts on.

import { MODULE_ID, SOCKET, debug, warn } from "../constants";
import { getAssistantName } from "../chat/assistant";
import { askerScene, generatePlayerAnswer, playerVerbContext } from "./answer";
import { executeActs } from "../verbs";
import { firstDirective } from "./directives";
import { registerPendingAdjudication } from "./adjudication";
import { applyMemoryDirectives } from "../rag/memory-writes";
import { getTtsAutoRead } from "../media/config";
import { speakShared } from "../media/tts";
import { isPrimaryGM, userAndGms } from "../util/gm";
import { hasPrivateCheckResult } from "../util/table-chat";
import { detects } from "../combat/entry";
import { sanitizeUserText } from "../util/sanitize";
import { selectedTokenIds, speakerLabel, speakerNames, speakingTokens } from "../util/speaker";

/** Socket message type for a player -> GM "Ask the Table" request. */
export const PLAYER_ASK = "player-ask" as const;

/**
 * Socket message type for the GM's immediate "I have this" receipt, sent before generation starts.
 * Two jobs: it tells the asking client the request survived the socket hop (so a failure can name
 * WHICH hop broke instead of just timing out), and it tells other GMs to stand down.
 */
export const PLAYER_ACK = "player-ask-ack" as const;

/** Local hook fired when an ack arrives, so the panel can cancel its "nobody picked this up" timer. */
export const PLAYER_ACK_HOOK = "noodlr.playerAskAck" as const;

export interface PlayerAckPayload {
  type: typeof PLAYER_ACK;
  requestId: string;
  gmName: string;
}

/** Envelope emitted by a player client (or handled locally by a GM testing their own panel). */
export interface PlayerAskPayload {
  type: typeof PLAYER_ASK;
  requestId: string;
  userId: string;
  userName: string;
  text: string;
  /** The asker's selected tokens. Client-written: `speakingTokens` keeps only ones they own. */
  tokenIds?: string[];
}

/** Flag payload attached to the public result message; adopted into open player panels. */
export interface PlayerBotFlag {
  requestId: string;
  askUserId: string;
  askUserName: string;
  question: string;
  answer: string;
  /** Set on a check's result: the skill or ability rolled, so the result can be found again. */
  check?: string;
}

function randomId(): string {
  return (foundry as any)?.utils?.randomID?.() ?? Math.random().toString(36).slice(2);
}

/**
 * Hard ceiling on one player question. Nothing in the provider path times out on its own — a stalled
 * request or a stream that never closes would otherwise leave the asking player watching a spinner
 * forever with no error anywhere. Generous enough for a slow model, short enough to stay a chat.
 */
const GENERATION_TIMEOUT_MS = 90_000;

/** How long a non-primary GM waits for the primary's ack before answering the request itself. */
const TAKEOVER_DELAY_MS = 4_000;

/** requestIds some GM has acknowledged, so a standby GM knows not to take over. */
const acked = new Set<string>();

/** Announce that this GM has taken responsibility for a relayed question. */
function emitAck(requestId: string): void {
  acked.add(requestId);
  const ack: PlayerAckPayload = {
    type: PLAYER_ACK,
    requestId,
    gmName: game.user?.name ?? "GM",
  };
  game.socket?.emit(SOCKET, ack);
}

/** The authenticated sender of a socket message, as resolved from `game.users`. */
export interface SocketSender {
  id: string;
  name?: string;
  isGM?: boolean;
}

const REQUEST_ID = /^[\w-]{1,64}$/;

/**
 * Record an ack and let the asking panel know its question was picked up. Only a GM may ack: a
 * player-forged ack would suppress a standby GM's takeover.
 */
export function handlePlayerAckSocket(
  data: PlayerAckPayload,
  sender: SocketSender | undefined,
): void {
  if (!sender?.isGM) return;
  if (typeof data?.requestId !== "string" || !REQUEST_ID.test(data.requestId)) return;
  acked.add(data.requestId);
  window.setTimeout(() => acked.delete(data.requestId), TAKEOVER_DELAY_MS * 4);
  debug("players/relay: ask acknowledged", { requestId: data.requestId, by: data.gmName });
  Hooks.callAll(PLAYER_ACK_HOOK, data.requestId);
}

/**
 * Send an "Ask the Table" request. Non-GM players emit it to the GM over the socket; a GM testing
 * their own player panel handles it locally (Foundry sockets do not loop back to the sender).
 * Returns the payload so the panel can match the eventual answer by requestId.
 */
export function sendPlayerAsk(text: string): PlayerAskPayload {
  const payload: PlayerAskPayload = {
    type: PLAYER_ASK,
    requestId: randomId(),
    userId: game.user?.id ?? "",
    userName: game.user?.name ?? "Player",
    text,
    tokenIds: selectedTokenIds(),
  };
  if (game.user?.isGM) {
    debug("players/relay: handling locally (GM)", { requestId: payload.requestId });
    void handlePlayerAsk(payload, { local: true });
  } else if (game.socket) {
    debug("players/relay: emitting to GM over socket", {
      requestId: payload.requestId,
      socket: SOCKET,
      activeGM: (game.users as any)?.activeGM?.name ?? null,
    });
    // A relayed question can only be answered by an online GM, so say so up front rather than let the
    // ack timeout explain it later.
    if (!(game.users as any)?.activeGM) {
      warn("player-bot: no active GM online — question cannot be answered");
      ui.notifications?.warn(game.i18n.localize("NOODLR.Players.NoGM"));
    }
    game.socket.emit(SOCKET, payload);
  } else {
    warn("player-bot: no socket available; question not sent");
  }
  return payload;
}

/**
 * Rebuild a relayed question from the authenticated sender. The payload's `userId` / `userName`
 * are client-written and ignored; a GM never relays its own question (it handles it locally), so a
 * GM sender is refused too. Returns null for anything malformed.
 */
export function playerAskFromSocket(
  data: unknown,
  sender: SocketSender | undefined,
): PlayerAskPayload | null {
  if (!sender || sender.isGM) return null;
  const d = data as Partial<PlayerAskPayload> | undefined;
  if (typeof d?.requestId !== "string" || !REQUEST_ID.test(d.requestId)) return null;
  const text = sanitizeUserText(d.text, { maxLength: 4000 });
  if (!text) return null;
  return {
    type: PLAYER_ASK,
    requestId: d.requestId,
    userId: sender.id,
    userName: sanitizeUserText(sender.name, { maxLength: 64, allowNewlines: false }) || "Player",
    text,
    tokenIds: Array.isArray(d.tokenIds) ? d.tokenIds.slice(0, 8) : [],
  };
}

/**
 * GM-side handler. `local` means this GM invoked it directly (testing their own panel), so the
 * primary-GM dedupe guard is skipped. Generates the players-only bot answer and posts it publicly.
 */
export async function handlePlayerAsk(
  payload: PlayerAskPayload,
  opts: { local?: boolean } = {},
): Promise<void> {
  if (!game.user?.isGM) return;
  if (!opts.local && !isPrimaryGM()) {
    // Stand by rather than drop it. If the GM Foundry named as primary is a stale session that will
    // never answer, silently ignoring the request black-holes the entire feature with no output
    // anywhere. Wait briefly for that GM's ack; if none comes, answer it ourselves.
    const primary = (game.users as any)?.activeGM;
    warn(
      `player-bot: standing by — Foundry names ${primary?.name ?? "another GM"} as the primary GM. ` +
        `Taking over in ${TAKEOVER_DELAY_MS / 1000}s if they don't acknowledge.`,
    );
    window.setTimeout(() => {
      if (acked.has(payload.requestId)) return;
      warn("player-bot: the primary GM never acknowledged; answering it here instead");
      emitAck(payload.requestId);
      void handlePlayerAsk(payload, { local: true });
    }, TAKEOVER_DELAY_MS);
    return;
  }

  // Tell the asker (and any standby GM) that this request is being worked on, before the slow part.
  if (!opts.local) emitAck(payload.requestId);

  const text = (payload.text ?? "").trim();
  if (!text) {
    warn("player-bot: empty question received; nothing to answer");
    return;
  }
  // Who is asking: the character(s) the player had selected, else the player above the table.
  const askUser = (game as any).users?.get(payload.userId);
  const speakers = speakingTokens(askUser, {
    scene: askerScene(askUser),
    ids: payload.tokenIds ?? [],
  });
  const asker = speakerLabel(payload.userName, speakers);
  debug("players/relay: GM handling request", {
    requestId: payload.requestId,
    from: asker,
    text,
  });

  let answer: string;
  // A recap of the asker's own private results, shown only to them and the GMs. The answer itself
  // is always the table's: what creatures say and do must reach everyone.
  let privateNote = "";
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), GENERATION_TIMEOUT_MS);
  let timedOut = false;
  abort.signal.addEventListener("abort", () => {
    timedOut = true;
  });
  try {
    const result = await generatePlayerAnswer(
      text,
      payload.userName,
      abort.signal,
      payload.userId,
      speakers,
    );
    answer = stripRefs(result.text);
    // Honoured only when the asker has a private result to draw on.
    const priv = firstDirective(result.directives, "PRIVATE");
    if (priv && hasPrivateCheckResult(payload.userId))
      privateNote = stripRefs(sanitizeUserText(priv.data.text, { maxLength: 1200 }));

    // If the bot escalated a privileged check, register it so the player's real roll (captured from
    // the chat log) resolves it against gm_* truth. The posted text is the "roll X" ask.
    const adj = firstDirective(result.directives, "ADJUDICATE");
    if (adj) {
      const d = adj.data as Record<string, unknown>;
      // These fields were written by a model reading player text, and they reach the GM-side
      // adjudicator's prompt next to GM secrets: cap them so a player cannot smuggle a speech in.
      const field = (v: unknown, fallback: string): string =>
        sanitizeUserText(typeof v === "string" ? v : fallback, { maxLength: 300 }) || fallback;
      registerPendingAdjudication({
        requestId: payload.requestId,
        userId: payload.userId,
        askUserName: asker,
        pc: field(d.pc, speakerNames(speakers) || payload.userName),
        target: field(d.target, ""),
        skill: field(d.skill, "a check"),
        question: field(d.question, text.slice(0, 300)),
        targetUuid: perceivedRef(d.ref, speakers)?.uuid,
      });
      if (!answer.trim()) {
        answer = game.i18n.format("NOODLR.Players.RollPrompt", { skill: String(d.skill ?? "a") });
      }
    }

    // Execute any memory writes the players-bot emitted (enforced to player_* silos + audited).
    await applyMemoryDirectives("player", result.directives);

    // Player actions run as the asking user (from the socket sender), with every precondition in
    // code. The bot described the attempt; the outcome is appended in words safe for players.
    const verbs = playerVerbContext(askUser, speakers);
    if (verbs && result.directives.some((d) => d.verb === "ACT")) {
      const outcomes = await executeActs(result.directives, verbs);
      const lines = outcomes.map((r) => `(${r.playerMessage ?? r.summary})`);
      if (lines.length) answer = [answer.trim(), ...lines].filter(Boolean).join("\n\n");
    }
  } catch (err) {
    // Always warn (not debug-gated): a swallowed failure here is exactly what made this silent.
    if (timedOut) {
      warn(`player-bot generation timed out after ${GENERATION_TIMEOUT_MS / 1000}s`);
      answer = game.i18n.localize("NOODLR.Players.Timeout");
    } else {
      warn("player-bot generation failed:", err);
      answer = game.i18n.localize("NOODLR.Players.GenFailed");
    }
  } finally {
    clearTimeout(timer);
  }
  if (!answer.trim() && !privateNote) {
    warn("player-bot produced an empty answer; posting the fallback notice");
    answer = game.i18n.localize("NOODLR.Players.GenFailed");
  }

  if (answer.trim()) {
    await postPlayerResult({
      requestId: payload.requestId,
      askUserId: payload.userId,
      askUserName: asker,
      question: text,
      answer,
    });
  }
  if (privateNote) {
    await postPlayerResult(
      {
        requestId: answer.trim() ? `${payload.requestId}:private` : payload.requestId,
        askUserId: payload.userId,
        askUserName: asker,
        question: game.i18n.localize("NOODLR.Players.PrivateNote"),
        answer: privateNote,
      },
      userAndGms(payload.userId),
    );
  }

  // Read the answer aloud, honouring the same auto-read toggle as the GM co-pilot. Synthesized here
  // (the GM's client holds the credentials) but played on every client, so the player who asked
  // actually hears the reply. The private recap is never read aloud: every client would hear it.
  if (getTtsAutoRead() && answer.trim()) {
    try {
      await speakShared(answer);
    } catch (err) {
      warn("player-bot: reading the answer aloud failed:", err);
    }
  }
}

/** Remove `[ref <token id>]` tags (the briefing's, for the model only) from text a player reads. */
export function stripRefs(text: string): string {
  return text.replace(/\s*\[ref [A-Za-z0-9]{16}\]/g, "");
}

/**
 * The token a check's `ref` names, only when one of the asking player's speaking tokens perceives it
 * (the briefing's own rule: never hidden, never secret). A ref is model-written from player text, so
 * anything else is ignored and the check is adjudicated from the description alone.
 */
export function perceivedRef(ref: unknown, speakers: any[]): any | null {
  if (typeof ref !== "string" || !/^[A-Za-z0-9]{16}$/.test(ref)) return null;
  for (const s of speakers) {
    const doc = s?.parent?.tokens?.get?.(ref);
    if (!doc?.object || !s?.object || doc === s) continue;
    if (doc.hidden || Number(doc.disposition) === -2) continue;
    if (doc.actor?.hasPlayerOwner || detects(s.object, doc.object)) return doc;
  }
  return null;
}

/**
 * Post the player-bot result as a ChatMessage: public, or whispered to `whisperTo` (a private
 * roll's outcome).
 */
export async function postPlayerResult(flag: PlayerBotFlag, whisperTo?: string[]): Promise<void> {
  const esc = (s: string): string =>
    (globalThis as any).Handlebars?.escapeExpression?.(s) ?? String(s);
  const content =
    `<div class="noodlr-player-card">` +
    `<p class="noodlr-player-card__q"><i class="fa-solid fa-user"></i> ` +
    `<strong>${esc(flag.askUserName)}</strong>: ${esc(flag.question)}</p>` +
    `<div class="noodlr-player-card__a">${esc(flag.answer)}</div>` +
    `</div>`;
  try {
    await (globalThis as any).ChatMessage.create({
      content,
      speaker: { alias: getAssistantName() },
      ...(whisperTo?.length ? { whisper: whisperTo } : {}),
      flags: { [MODULE_ID]: { playerBot: flag } },
    });
    debug("players/relay: result posted", { requestId: flag.requestId });
  } catch (err) {
    warn("player-bot result post failed:", err);
  }
}
