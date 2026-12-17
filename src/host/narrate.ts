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
import { recentCheckResults, recentTableChat } from "../util/table-chat";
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
const TABLE_LINES = 16;

/**
 * For a batch with chat in it: the table's public chat up to now, the batch's lines marked NEW.
 * Up to now, not up to the batch, so a check result posted after a player's line is seen before
 * answering it. Returns the ids shown, so those events are not listed twice.
 */
function tableTranscript(events: TableEvent[]): { text: string; shown: Set<string> } {
  const ids = new Set(events.flatMap((e) => (e.kind === "chat" ? [e.messageId] : [])));
  if (!ids.size) return { text: "", shown: new Set() };
  const { lines, ids: shown } = recentTableChat(TABLE_LINES, ids);
  const text = lines.length
    ? `At the table, oldest first (lines marked NEW just happened):\n${lines.join("\n")}\n\n`
    : "";
  return { text, shown };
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
  const transcript = tableTranscript(events);
  const rest = events.filter((e) => e.kind !== "chat" || !transcript.shown.has(e.messageId));
  const digest = defangDirectives(transcript.text + describeEvents(rest));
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

    // Results the speaking players already have, which a busy table scrolls out of recent chat. Only
    // public ones: this narration is read by everyone, and a private outcome is its player's alone.
    const checks = [
      ...new Set(events.flatMap((e) => (e.kind === "chat" ? [e.userId] : []))),
    ].flatMap((id) => {
      const name = (game.users as any)?.get(id)?.name ?? "a player";
      return recentCheckResults(id, 2, { publicOnly: true }).map((l) => `${l} (${name})`);
    });
    if (checks.length) {
      messages.push({
        role: "system",
        content: defangDirectives(
          `# Check results already resolved for these players\n${checks.join("\n")}`,
        ),
      });
    }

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
