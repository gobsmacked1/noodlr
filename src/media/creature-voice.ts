// Per-creature-type TTS voices. The GM assigns a distinct voice to each D&D-style creature
// type/subtype; when Noodlr speaks for an actor without a voice of its own, we look up its type and
// use that voice. (A pitch setting was removed in 0.9.8: almost no speech API accepts one, so it
// silently did nothing; a stored pitch is ignored.)

import { MODULE_ID, MEDIA_SETTINGS } from "../constants";

/** Canonical creature types/subtypes the GM can assign voices to (user-provided list). */
export const CREATURE_TYPES: readonly string[] = [
  "Aberration",
  "Beast",
  "Celestial",
  "Construct",
  "Dragon",
  "Elemental",
  "Fey",
  "Fiend",
  "Fiend (demon)",
  "Fiend (devil)",
  "Giant",
  "Humanoid",
  "Humanoid (any race)",
  "Humanoid (dwarf)",
  "Humanoid (elf)",
  "Humanoid (gnoll)",
  "Humanoid (gnome)",
  "Humanoid (goblinoid)",
  "Humanoid (grimlock)",
  "Humanoid (human)",
  "Humanoid (kobold)",
  "Humanoid (lizardfolk)",
  "Humanoid (merfolk)",
  "Humanoid (orc)",
  "Humanoid (sahuagin)",
  "Monstrosity",
  "Monstrosity (titan)",
  "Ooze",
  "Plant",
  "Swarm of tiny beasts",
  "Undead",
];

export interface CreatureVoice {
  voice: string;
}

export function normalizeTypeKey(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

function readTable(): Record<string, CreatureVoice> {
  try {
    return JSON.parse(
      (game.settings.get(MODULE_ID, MEDIA_SETTINGS.ttsCreatureVoices) as string) || "{}",
    );
  } catch {
    return {};
  }
}

export function getCreatureVoiceTable(): Record<string, CreatureVoice> {
  return readTable();
}

export async function setCreatureVoiceTable(table: Record<string, CreatureVoice>): Promise<void> {
  await game.settings.set(MODULE_ID, MEDIA_SETTINGS.ttsCreatureVoices, JSON.stringify(table));
}

/**
 * Derive a creature-type key from an actor. Works with dnd5e's
 * `system.details.type = { value, subtype, custom }` (or a plain string). Returns e.g.
 * "humanoid (elf)" or "dragon". Empty string when it can't be determined.
 */
export function creatureTypeKeyFromActor(actor: unknown): string {
  const type = (actor as { system?: { details?: { type?: unknown } } })?.system?.details?.type;
  if (!type) return "";
  if (typeof type === "string") return normalizeTypeKey(type);
  const t = type as { value?: string; subtype?: string; custom?: string };
  const base = (t.value || t.custom || "").trim();
  if (!base) return "";
  const sub = (t.subtype || "").trim();
  return normalizeTypeKey(sub ? `${base} (${sub})` : base);
}

/**
 * Resolve a voice for an actor from the table. Tries the full "type (subtype)" key first,
 * then falls back to the base type. Returns null when nothing matches.
 */
export function resolveVoiceForActor(actor: unknown): CreatureVoice | null {
  const table = readTable();
  const full = creatureTypeKeyFromActor(actor);
  if (!full) return null;
  const byFull = Object.entries(table).find(([k]) => normalizeTypeKey(k) === full);
  if (byFull) return byFull[1];
  // Fall back to the base type (strip the "(subtype)").
  const base = full.replace(/\s*\(.*\)\s*$/, "").trim();
  const byBase = Object.entries(table).find(([k]) => normalizeTypeKey(k) === base);
  return byBase ? byBase[1] : null;
}

/**
 * The voice an actor speaks in, most specific first (decided by the user 2026-12-09):
 *   1. its own voice (Voice editor) — e.g. the goblin boss among a horde — with no narration style;
 *   2. its creature type's voice — the rest of the horde — with no narration style;
 *   3. nothing defined: the assistant (Polly) entirely, her voice AND her narration style.
 * Undefined fields fall through to the assistant's: `instructions` undefined = her style.
 */
export function voiceFor(
  actor: unknown,
  ownVoice: { model: string; voice: string } | null,
): { voice?: string; model?: string; instructions?: string } {
  if (ownVoice) {
    return {
      voice: ownVoice.voice || undefined,
      model: ownVoice.model || undefined,
      instructions: "",
    };
  }
  const creature = resolveVoiceForActor(actor);
  if (creature?.voice) return { voice: creature.voice, instructions: "" };
  return {};
}

/**
 * Speak text as an actor, in the voice `voiceFor` picks. `shared` plays it on every client
 * (honouring the broadcast toggle); otherwise only here.
 */
export async function speakForActor(
  text: string,
  actor: unknown,
  opts: { shared?: boolean } = {},
): Promise<void> {
  const { speak, speakShared, warnSpeechFailed } = await import("./tts");
  const { actorVoiceOf } = await import("../actors/art");
  const voice = voiceFor(actor, actorVoiceOf(actor));
  try {
    await (opts.shared ? speakShared : speak)(text, voice);
  } catch (err) {
    warnSpeechFailed(err);
  }
}
