// Read in-character chat aloud. When a line is posted in character (Foundry's IC style: typed with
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
import { getTtsEnabled, getReadInCharacter } from "./config";
import { speakForActor } from "./creature-voice";

/** Longer lines are cut at a sentence end near this length: a speech, not an audiobook. */
const MAX_CHARS = 400;

/** What to say and who says it, or null when this message is not a spoken in-character line. */
export function inCharacterLine(message: any): { text: string; actor: any } | null {
  const IC = (globalThis as any).CONST?.CHAT_MESSAGE_STYLES?.IC ?? 2;
  if (message?.style !== IC) return null;
  if ((message.whisper?.length ?? 0) > 0 || message.blind) return null;
  if ((message.rolls?.length ?? 0) > 0) return null;
  if (message.flags?.[MODULE_ID]) return null;
  const ChatMessage = (globalThis as any).ChatMessage;
  const actor = ChatMessage?.getSpeakerActor?.(message.speaker) ?? null;
  if (!actor) return null;
  const text = clip(visibleText(String(message.content ?? "")));
  return text ? { text, actor } : null;
}

function clip(text: string): string {
  if (text.length <= MAX_CHARS) return text;
  const cut = text.slice(0, MAX_CHARS);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > MAX_CHARS / 2 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
}

/** Hook chat creation. Every client registers; only the primary GM speaks, once for the table. */
export function initInCharacterSpeech(): void {
  Hooks.on("createChatMessage", (message: any) => {
    if (!getReadInCharacter() || !getTtsEnabled() || !isPrimaryGM()) return;
    const line = inCharacterLine(message);
    if (line) void speakForActor(line.text, line.actor, { shared: true });
  });
}
