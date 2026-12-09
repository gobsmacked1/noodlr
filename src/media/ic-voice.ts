// Read chat aloud: in-character lines in the speaker's voice, and (separately toggled) the GM's
// untagged narration in the disembodied narrator voice (`narrationLine` below).
//
// In character: when a line is posted in character (Foundry's IC style: typed with
// a token selected, or with /ic), the primary GM's client speaks it in that character's voice —
// its own (the Voice editor), else its creature type's, else the default — and broadcasts it,
// because players cannot upload the audio every client plays. Off by default: each line is a paid
// speech call.
//
// Spoken: public IC messages with a speaking actor. Not spoken: emotes, out-of-character chat,
// whispers, blind messages, rolls, and noodlr's own cards (the `say` action already speaks its
// line). The actor comes from the message's speaker only, never core's fallback to the author's
// assigned character (see util/speaker.ts for why that fallback misattributes).

import { MODULE_ID } from "../constants";
import { isPrimaryGM } from "../util/gm";
import { visibleText } from "../actors/sheet";
import { getNarratorVoice, getReadInCharacter, getReadNarration, getTtsEnabled } from "./config";
import { speakForActor } from "./creature-voice";
import { speakShared, warnSpeechFailed } from "./tts";

/** Longer lines are cut at a sentence end near this length: a speech, not an audiobook. */
const MAX_CHARS = 400;

/**
 * Polyglot (detected, never required) scrambles a line for players whose characters don't speak its
 * language; reading it aloud would hand them the original. Only lines in the world's default
 * language — Polyglot's `defaultLanguage` setting, else "common" — or untagged lines are spoken.
 */
export function inCommonTongue(message: any): boolean {
  const lang = String(message?.flags?.polyglot?.language ?? "")
    .trim()
    .toLowerCase();
  if (!lang) return true;
  let common = "common";
  try {
    common = String(game.settings.get("polyglot", "defaultLanguage") || "common").toLowerCase();
  } catch {
    // Polyglot not installed or setting unregistered: the tag is all we have.
  }
  return lang === common.trim();
}

/** What to say and who says it, or null when this message is not a spoken in-character line. */
export function inCharacterLine(message: any): { text: string; actor: any } | null {
  const IC = (globalThis as any).CONST?.CHAT_MESSAGE_STYLES?.IC ?? 2;
  if (message?.style !== IC) return null;
  if ((message.whisper?.length ?? 0) > 0 || message.blind) return null;
  if ((message.rolls?.length ?? 0) > 0) return null;
  if (message.flags?.[MODULE_ID]) return null;
  if (!inCommonTongue(message)) return null;
  const ChatMessage = (globalThis as any).ChatMessage;
  const actor = ChatMessage?.getSpeakerActor?.(message.speaker) ?? null;
  if (!actor) return null;
  const text = clip(visibleText(String(message.content ?? "")));
  return text ? { text, actor } : null;
}

/** Markup a person types into chat (Foundry wraps it in <p>); anything else is some module's card. */
const CARD_MARKUP = /<(?!\/?(?:p|br|em|strong|i|b|u|span|a)\b)[a-z]/i;

/**
 * The Gamemaster's narration: a public line a GM typed with no speaking actor. Foundry 14
 * (`ChatLog#processMessage`) stores plain typed text as OUT-OF-CHARACTER in every message mode but
 * "In Character" — the same style as `/ooc` — so OOC counts here, and an explicit `/ooc` is told
 * apart when it is typed (see `narrationIntent`: it gets `flags.noodlr.ooc`). Not emotes, whispers,
 * rolls, anything with a speaking actor, noodlr's own cards (Polly's mirrored narration is already
 * spoken), or any module's card.
 */
export function narrationLine(message: any): string | null {
  const styles = (globalThis as any).CONST?.CHAT_MESSAGE_STYLES ?? {};
  const plain = [styles.OTHER ?? 0, styles.OOC ?? 1];
  if (!message?.author?.isGM || !plain.includes(message.style)) return null;
  if ((message.whisper?.length ?? 0) > 0 || message.blind) return null;
  if ((message.rolls?.length ?? 0) > 0) return null;
  // noodlr's own lines are spoken by their own path. Other modules' flags are NOT a reason to skip:
  // some tag every typed message (Polyglot adds its language to chat).
  if (message.flags?.[MODULE_ID]) return null;
  if (!inCommonTongue(message)) return null;
  // Typed chat is the base type; a system's chat cards have their own.
  if (message.type && message.type !== "base") return null;
  const ChatMessage = (globalThis as any).ChatMessage;
  if (ChatMessage?.getSpeakerActor?.(message.speaker)) return null;
  const html = String(message.content ?? "");
  if (CARD_MARKUP.test(html)) return null;
  return clip(visibleText(html)) || null;
}

function clip(text: string): string {
  if (text.length <= MAX_CHARS) return text;
  const cut = text.slice(0, MAX_CHARS);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > MAX_CHARS / 2 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
}

/**
 * What to do with a line a GM is sending, decided from the raw text before Foundry parses it:
 *   "ooc"     — an explicit `/ooc`: table talk, mark it so it is never read as narration;
 *   "narrate" — plain text in "In Character" mode with no token selected, which Foundry would
 *               refuse ("You cannot chat in-character without an identified speaker"): post it as
 *               the GM's narration instead;
 *   "pass"    — anything else: leave it to Foundry.
 */
export function narrationIntent(
  text: string,
  messageMode: string,
  hasSpeaker: boolean,
): "ooc" | "narrate" | "pass" {
  const plain = text.replace(/<[^>]+>/g, "").trim();
  if (/^\/ooc\s/i.test(plain)) return "ooc";
  if (plain.startsWith("/") || !plain) return "pass";
  return messageMode === "ic" && !hasSpeaker ? "narrate" : "pass";
}

/** Post (and speak) a GM's narration line that Foundry would have refused. */
async function postNarration(html: string): Promise<void> {
  const ChatMessage = (globalThis as any).ChatMessage;
  const styles = (globalThis as any).CONST?.CHAT_MESSAGE_STYLES ?? {};
  await ChatMessage.create({
    content: html,
    style: styles.OTHER ?? 0,
    speaker: { alias: game.user?.name ?? "Gamemaster" },
    flags: { [MODULE_ID]: { narration: true } },
  });
  const text = clip(visibleText(html));
  if (text && getTtsEnabled()) void speakShared(text, getNarratorVoice()).catch(warnSpeechFailed);
}

/** Hook chat creation. Every client registers; only the primary GM speaks, once for the table. */
export function initInCharacterSpeech(): void {
  // Before Foundry parses a GM's line (`chatMessage` passes the raw text and the chat data it will
  // create from). Only while narration reading is on: otherwise Foundry behaves exactly as before.
  Hooks.on("chatMessage", (_log: unknown, message: string, chatData: any): boolean => {
    if (!game.user?.isGM || !getReadNarration()) return true;
    const hasSpeaker = Boolean(chatData?.speaker?.actor || chatData?.speaker?.token);
    let mode = "public";
    try {
      mode = String(game.settings.get("core", "messageMode"));
    } catch {
      // Older cores have no message mode; nothing to work around there.
    }
    const intent = narrationIntent(String(message ?? ""), mode, hasSpeaker);
    if (intent === "ooc") {
      chatData.flags = { ...(chatData.flags ?? {}), [MODULE_ID]: { ooc: true } };
      return true;
    }
    if (intent === "narrate") {
      void postNarration(String(message ?? "").trim());
      return false;
    }
    return true;
  });

  Hooks.on("createChatMessage", (message: any) => {
    if (!getTtsEnabled() || !isPrimaryGM()) return;
    if (getReadInCharacter()) {
      const line = inCharacterLine(message);
      if (line) {
        void speakForActor(line.text, line.actor, { shared: true });
        return;
      }
    }
    if (getReadNarration()) {
      const text = narrationLine(message);
      if (text) void speakShared(text, getNarratorVoice()).catch(warnSpeechFailed);
    }
  });
}
