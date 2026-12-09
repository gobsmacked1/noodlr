// "What does my character know?" — a player asks from their panel; the primary GM's client reads
// player-visible memory only (PLAYER_QUERY_SILOS, never gm_*), has the chat model summarise it for
// that character, and whispers the summary to the asking player and the GMs. The asker is the
// socket sender, never a name in the payload.

import { MODULE_ID, SOCKET, warn } from "../constants";
import { getAssistantName } from "../chat/assistant";
import { getFeatureConfig } from "../providers/config";
import { chatCompletion } from "../providers/chat-client";
import { isConfigured, type ChatMessage } from "../providers/types";
import { retrieveContext } from "../rag/retrieval";
import { isRagEnabled } from "../rag/config";
import { PLAYER_QUERY_SILOS } from "../rag/silos";
import { KNOWLEDGE_SUMMARY_PROMPT } from "../prompts";
import { buildRulesetBlock } from "../system/ruleset";
import { renderMarkdown } from "../util/markdown";
import { parseDirectives } from "./directives";
import { selectedTokenIds, speakerNames, speakingTokens } from "../util/speaker";

export const PLAYER_KNOWLEDGE = "player-knowledge" as const;

/** One summary per player per minute: each one is a retrieval plus a model call. */
const COOLDOWN_MS = 60_000;
const TIMEOUT_MS = 90_000;
const lastAsked = new Map<string, number>();

/** Player side: ask the GM's client. A GM asking for themselves is answered locally. */
export function requestCharacterKnowledge(): void {
  if (game.user?.isGM) {
    void answerCharacterKnowledge(game.user, selectedTokenIds());
    return;
  }
  if (!(game.users as any)?.activeGM) {
    ui.notifications?.warn(game.i18n.localize("NOODLR.Players.NoGM"));
    return;
  }
  game.socket?.emit(SOCKET, { type: PLAYER_KNOWLEDGE, tokenIds: selectedTokenIds() });
  ui.notifications?.info(game.i18n.localize("NOODLR.Knowledge.Asked"));
}

async function whisper(user: any, title: string, body: string): Promise<void> {
  const esc = (s: string) => foundry.utils.escapeHTML(s);
  const gms = [...(game.users ?? [])].filter((u: any) => u.isGM).map((u: any) => u.id);
  const ChatMessage = (globalThis as any).ChatMessage;
  await ChatMessage.create({
    content: `<div class="noodlr-knowledge"><h3>${esc(title)}</h3>${renderMarkdown(body)}</div>`,
    whisper: [...new Set([user.id, ...gms])],
    speaker: { alias: getAssistantName() },
    flags: { [MODULE_ID]: { knowledge: true } },
  });
}

/**
 * GM side (primary GM): summarise what `user`'s character knows and whisper it to them. The character
 * is the one they had selected (`tokenIds`, checked as theirs), else their assigned one.
 */
export async function answerCharacterKnowledge(user: any, tokenIds: unknown = []): Promise<void> {
  if (!game.user?.isGM || !user) return;
  const now = Date.now();
  if (now - (lastAsked.get(user.id) ?? 0) < COOLDOWN_MS) {
    warn(`knowledge: ${user.name} asked again within a minute; ignored`);
    return;
  }
  lastAsked.set(user.id, now);

  const scenes = (game as any).scenes;
  const scene = scenes?.get?.(user.viewedScene) ?? scenes?.active ?? null;
  const character =
    speakerNames(speakingTokens(user, { scene, ids: tokenIds })) ||
    String(user.character?.name ?? user.name ?? "your character");
  const title = game.i18n.format("NOODLR.Knowledge.Title", { name: character });
  try {
    if (!isRagEnabled()) {
      await whisper(user, title, game.i18n.localize("NOODLR.Knowledge.NoMemory"));
      return;
    }
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const query =
      `What does ${character} know? ${character}'s quests, the people met, places visited, ` +
      `history, goals, belongings, reputation.`;
    const rag = await retrieveContext(query, signal, { silos: [...PLAYER_QUERY_SILOS] });
    if (!rag.block) {
      await whisper(user, title, game.i18n.format("NOODLR.Knowledge.Nothing", { name: character }));
      return;
    }
    const cfg = getFeatureConfig("chat");
    if (!isConfigured(cfg)) {
      await whisper(user, title, game.i18n.localize("NOODLR.Knowledge.NoChat"));
      return;
    }
    const messages: ChatMessage[] = [
      { role: "system", content: KNOWLEDGE_SUMMARY_PROMPT },
      { role: "system", content: buildRulesetBlock() },
      { role: "system", content: rag.block },
      { role: "user", content: `What does ${character} know so far?` },
    ];
    const raw = await chatCompletion(cfg, { messages, signal });
    const text = parseDirectives(raw).text.trim();
    await whisper(
      user,
      title,
      text || game.i18n.format("NOODLR.Knowledge.Nothing", { name: character }),
    );
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    warn(`knowledge: summary for ${user.name} failed: ${error}`);
    await whisper(user, title, game.i18n.localize("NOODLR.Players.GenFailed")).catch(
      () => undefined,
    );
  }
}
