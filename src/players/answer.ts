// Players-only "Ask the Table" generation (P2).
//
// Runs ON the GM's client (players relay their question in over the socket; see relay.ts), so the
// OpenRouter key / memory secret never leave the GM machine. The bot is deliberately minimal and
// scoped:
//   - System prompt: the players-only gatekeeper / unreliable-narrator prompt.
//   - Memory: PLAYER_QUERY_SILOS ONLY. gm_* is physically unreachable, so no prompt injection can
//     extract concealed knowledge — the guardrail is the retrieval scope, not the prompt.
//   - No lorebook / author's-note / combat block: those are GM canon and could leak.
// Privileged adjudication (Insight-on-a-lying-NPC etc.) is NOT handled here — that's the bot-to-bot
// relay in P3. P2 answers mundane, player-visible questions truthfully.

import { getFeatureConfig } from "../providers/config";
import { ChatClientError, chatCompletion } from "../providers/chat-client";
import { isConfigured, type ChatMessage } from "../providers/types";
import { retrieveContext } from "../rag/retrieval";
import { PLAYER_QUERY_SILOS } from "../rag/silos";
import { TABLE_ANSWER_RULES, getPlayersSystemPrompt } from "./prompts";
import { recentCheckResults, recentTableChat } from "../util/table-chat";

const RECENT_CHAT_LINES = 12;
import { debug, debugPayload, warn } from "../constants";
import { areVerbsEnabled, isTipsterEnabled } from "../prompt/settings";
import { buildVerbManifest, type VerbContext } from "../verbs";
import { buildTipsterBlock } from "../tipster/scene";
import { speakerNames } from "../util/speaker";
import { buildRulesetBlock } from "../system/ruleset";
import { sanitizeUserText } from "../util/sanitize";
import { bumpStats } from "../util/stats";
import { defangDirectives, parseDirectives, type Directive } from "./directives";

/** OpenAI message `name` fields disallow spaces/most punctuation; normalize. */
function sanitizeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64) || "player";
}

/**
 * The verb context for a relayed question: the asking user (resolved from the socket sender by the
 * relay) acting on the scene they are viewing. Null when player actions are switched off.
 */
export function playerVerbContext(askUser: any, speakers: any[] = []): VerbContext | null {
  if (!askUser || !areVerbsEnabled("players")) return null;
  return {
    audience: "player",
    user: askUser,
    scene: askerScene(askUser),
    source: "ask-the-table",
    speakers,
  };
}

/** The scene the asking user is viewing, not the one on the GM's canvas. */
export function askerScene(askUser: any): any {
  const scenes = (game as any).scenes;
  return scenes?.get?.(askUser?.viewedScene) ?? scenes?.active ?? null;
}

export interface PlayerAnswer {
  /** Player-facing text (directive lines already stripped). */
  text: string;
  /** Any action directives the bot emitted (ADJUDICATE / REMEMBER / UPDATE / FORGET). */
  directives: Directive[];
}

/**
 * Generate the players-only bot's answer to one question. The players bot reuses the GM's `chat`
 * provider/model. Directives are parsed out (the relay acts on them). Throws ChatClientError if the
 * provider is unconfigured or the request fails.
 */
export async function generatePlayerAnswer(
  question: string,
  askUserName: string,
  signal?: AbortSignal,
  askUserId?: string,
  speakers: any[] = [],
): Promise<PlayerAnswer> {
  const cfg = getFeatureConfig("chat");
  if (!isConfigured(cfg)) {
    throw new ChatClientError(
      "Chat provider is not configured. The GM must set the provider, model, and (for OpenRouter) API key.",
    );
  }

  // Re-sanitize GM-side too: a crafted socket payload could bypass the panel's input hygiene.
  const clean = sanitizeUserText(question, { maxLength: 2000, allowNewlines: true });
  if (!clean) throw new ChatClientError("Empty question.");

  // Player-visible memory only. gm_* silos are never queried on a player's behalf.
  const rag = await retrieveContext(clean, signal, { silos: [...PLAYER_QUERY_SILOS] });

  const messages: ChatMessage[] = [];
  const sys = getPlayersSystemPrompt();
  if (sys) messages.push({ role: "system", content: sys });
  messages.push({ role: "system", content: TABLE_ANSWER_RULES });
  // Same authoritative system statement the GM bot gets: this bot talks about checks and DCs, so
  // guessing the system from an adventure's name misleads players directly.
  messages.push({ role: "system", content: buildRulesetBlock() });
  if (rag.block) messages.push({ role: "system", content: defangDirectives(rag.block) });

  // Tipster: live scene briefing from the ASKING player's perspective, not the GM's — even though
  // this runs on the GM's client: the scene they are viewing, no hidden or secret tokens, no HP, and
  // only names their nameplates show. Per-token perception filtering arrives in T3.
  if (isTipsterEnabled("players")) {
    const askUser = askUserId ? (game as any).users?.get(askUserId) : undefined;
    const block = buildTipsterBlock({
      caller: "player",
      userName: askUserName,
      speakers,
      askUser,
      refs: true,
    });
    if (block) messages.push({ role: "system", content: defangDirectives(block) });
    else debug("players-bot: Tipster produced no block (no active scene?)");
  } else {
    debug("players-bot: Tipster disabled for the players' chat");
  }
  const verbs = playerVerbContext(
    askUserId ? (game as any).users?.get(askUserId) : undefined,
    speakers,
  );
  const manifest = verbs ? buildVerbManifest(verbs) : null;
  if (manifest) messages.push({ role: "system", content: manifest });
  // The asker's own results; private ones are marked, and TABLE_ANSWER_RULES keeps them out of a
  // public answer.
  const checks = askUserId ? recentCheckResults(askUserId) : [];
  if (checks.length) {
    messages.push({
      role: "system",
      content: defangDirectives(
        `# This player's latest check results (already resolved; answer from them, do not ask again)\n${checks.join("\n")}`,
      ),
    });
  }
  const recent = recentTableChat(RECENT_CHAT_LINES).lines;
  if (recent.length) {
    messages.push({
      role: "system",
      content: defangDirectives(`# Recent table chat (public, oldest first)\n${recent.join("\n")}`),
    });
  }
  messages.push({
    role: "user",
    content: clean,
    name: sanitizeName(speakerNames(speakers) || askUserName),
  });

  debugPayload("players-bot prompt", messages);
  const raw = (await chatCompletion(cfg, { messages, signal })).trim();
  debug("players-bot raw reply", { chars: raw.length, text: raw });
  if (!raw) warn("players-bot: provider returned an empty completion");
  bumpStats({ chatTurns: 1 });
  return parseDirectives(raw);
}
