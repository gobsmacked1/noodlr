// One model call for a batch of table events, while the hosted bot minds the table.
//
// Everything it writes is public, so it reads only what players may know: player-visible memory
// (PLAYER_QUERY_SILOS, never gm_*), the scene briefing from the player's point of view (no hidden
// tokens), and the Gamemaster's own note for a region, which is prep written to be narrated from.
// It may act only through the low-stakes verbs below; the allow-list is enforced by the executor,
// not by the prompt. Replies are posted as the assistant and read in her voice (automation speaks
// as Polly, per the voice table in AGENTS.md).

import { MODULE_ID, debug, warn } from "../constants";
import { getAssistantName } from "../chat/assistant";
import { getEffectiveChatSystemPrompt } from "../chat/system-prompt";
import { getTtsAutoRead, getTtsEnabled } from "../media/config";
import { speakShared } from "../media/tts";
import { defangDirectives, parseDirectives } from "../players/directives";
import { AUTOPILOT_PROMPT } from "../prompts";
import { chatCompletion } from "../providers/chat-client";
import { getFeatureConfig } from "../providers/config";
import { isConfigured, type ChatMessage } from "../providers/types";
import { retrieveContext } from "../rag/retrieval";
import { PLAYER_QUERY_SILOS } from "../rag/silos";
import { buildRulesetBlock } from "../system/ruleset";
import { buildTipsterBlock } from "../tipster/scene";
import { renderMarkdown } from "../util/markdown";
import { bumpStats } from "../util/stats";
import { buildVerbManifest, executeActs, type VerbContext } from "../verbs";
import { describeEvents, type TableEvent } from "./events";

/** What the bot may do on its own: speak, whisper, show, and light. Nothing that moves or takes. */
export const AUTONOMOUS_VERBS = ["say", "whisper", "show_journal", "show_image", "toggle_light"];

const TIMEOUT_MS = 60_000;

function eventUser(events: TableEvent[]): any {
  for (const e of events) {
    if ("userId" in e) {
      const u = (game.users as any)?.get(e.userId);
      if (u) return u;
    }
  }
  return null;
}

/** The scene a batch happened on: the player's viewed scene, else the active one. */
function eventScene(user: any): any {
  const scenes = (game as any).scenes;
  return scenes?.get?.(user?.viewedScene) ?? scenes?.active ?? null;
}

/** What the model writes when nothing at the table calls for the Gamemaster. */
const NO_REPLY = /^\[?\s*no reply\s*\]?\.?$/i;
const EARLIER_LINES = 12;

/** The public chat just before a batch of chat events: who said what, oldest first. */
function earlierChat(events: TableEvent[]): string {
  const ids = new Set(events.flatMap((e) => (e.kind === "chat" ? [e.messageId] : [])));
  if (!ids.size) return "";
  const all = [...((game as any).messages?.contents ?? [])];
  const first = all.findIndex((m: any) => ids.has(String(m.id)));
  const before = (first < 0 ? all : all.slice(0, first))
    .filter((m: any) => !(m.whisper ?? []).length && !m.blind)
    .slice(-EARLIER_LINES);
  const lines = before
    .map((m: any) => {
      const who = String(m.speaker?.alias || m.author?.name || "?");
      const text = String(m.content ?? "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 300);
      return text ? `- ${who}: ${text}` : "";
    })
    .filter(Boolean);
  return lines.length ? `Earlier at the table:\n${lines.join("\n")}\n\nJust now:\n` : "";
}

/** Narrate a batch and carry out what the reply asks for. Never throws. */
export async function narrateEvents(events: TableEvent[], speakers: any[] = []): Promise<void> {
  if (!events.length) return;
  const cfg = getFeatureConfig("chat");
  if (!isConfigured(cfg)) {
    warn("unattended GM: the chat provider is not configured; nothing narrated");
    return;
  }
  const user = eventUser(events);
  const scene = eventScene(user);
  const digest = defangDirectives(earlierChat(events) + describeEvents(events));
  const signal = AbortSignal.timeout(TIMEOUT_MS);

  try {
    const messages: ChatMessage[] = [];
    const sys = getEffectiveChatSystemPrompt();
    if (sys) messages.push({ role: "system", content: sys });
    messages.push({ role: "system", content: buildRulesetBlock() });
    messages.push({ role: "system", content: AUTOPILOT_PROMPT });

    const rag = await retrieveContext(digest, signal, { silos: [...PLAYER_QUERY_SILOS] });
    if (rag.block) messages.push({ role: "system", content: defangDirectives(rag.block) });

    const brief = buildTipsterBlock({
      caller: "player",
      userName: user?.name,
      askUser: user ?? undefined,
      speakers,
    });
    if (brief) messages.push({ role: "system", content: defangDirectives(brief) });

    const ctx: VerbContext = {
      audience: "gm",
      user: game.user,
      scene,
      source: "unattended-gm",
      allow: AUTONOMOUS_VERBS,
      autonomous: true,
    };
    const manifest = buildVerbManifest(ctx);
    if (manifest) messages.push({ role: "system", content: manifest });
    messages.push({ role: "user", content: digest });

    debug("unattended GM: request", { events: events.map((e) => e.kind), chars: digest.length });
    const raw = (await chatCompletion(cfg, { messages, signal })).trim();
    bumpStats({ chatTurns: 1 });
    const parsed = parseDirectives(raw);
    let text = parsed.text.trim();
    if (NO_REPLY.test(text)) text = "";

    if (text) {
      const assistant = getAssistantName();
      await (globalThis as any).ChatMessage.create({
        content: renderMarkdown(text),
        speaker: { alias: assistant },
        flags: { [MODULE_ID]: { autopilot: events.map((e) => e.kind) } },
      });
    }
    const results = await executeActs(parsed.directives, ctx);
    for (const r of results.filter((x) => !x.ok)) {
      warn(`unattended GM: ${r.verb} failed: ${r.summary}`);
    }
    if (text && getTtsEnabled() && getTtsAutoRead()) await speakShared(text);
  } catch (err) {
    warn("unattended GM: narration failed:", err);
  }
}
