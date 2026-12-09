// Every editable prompt field in one place.
//
// This registry is the single source of truth for four things that used to disagree: what a fresh
// world gets, what the settings form shows, what a per-field Reset restores, and which fields an
// upgrading world needs seeded.
//
// CONVENTION (decided 2026-08-01) — the stored value is authoritative. A field showing text means
// that text is what gets sent; a field the user empties sends nothing. Previously an empty setting
// silently fell back to an embedded default, which meant the form could show a blank box while the
// module quietly used a ~1,000-token prompt the user could neither see nor edit. Every field now
// ships pre-filled with its default and carries a Reset button as the way back.

import { MODULE_ID, SETTINGS, warn } from "../constants";
import { isPrimaryGM } from "../util/gm";
import {
  DM_SYSTEM_PROMPT,
  DEFAULT_COMBAT_REMINDER,
  DEFAULT_AUTHOR_NOTE,
  DEFAULT_POST_HISTORY,
  PLAYERS_SYSTEM_PROMPT,
  GM_ADJUDICATION_PROMPT,
  IMAGE_EXPAND_SYSTEM_PROMPT,
  MAP_DEFAULT_POSITIVE,
  SCENE_STYLE_DEFAULT,
  PORTRAIT_STYLE_DEFAULT,
  TOKEN_STYLE_DEFAULT,
  SCENE_NEGATIVE_DEFAULT,
  PORTRAIT_NEGATIVE_DEFAULT,
  TOKEN_NEGATIVE_DEFAULT,
  MAP_NEGATIVE_DEFAULT,
  PORTRAIT_EXPAND_PROMPT,
  TOKEN_EXPAND_PROMPT,
  MAP_EXPAND_PROMPT,
  VIDEO_STYLE_DEFAULT,
  VIDEO_NEGATIVE_DEFAULT,
  VIDEO_EXPAND_PROMPT,
  MUSIC_STYLE_DEFAULT,
  TTS_INSTRUCTIONS_DEFAULT,
  NARRATOR_INSTRUCTIONS_DEFAULT,
  RETIRED_PROMPT_DEFAULTS,
  SYSTEM_PROMPT_MAX_LENGTH,
} from "./index";

/**
 * The placeholder earlier versions shipped in prompt fields that had no real text yet. No field
 * defaults to it any more (2026-12-07), but worlds created before then still store it, so it is
 * still recognized: `promptValue` sends nothing for it, and `replacePlaceholderPrompts` swaps it for
 * the real default once.
 */
export const TBD = "TBD_IGNORE_ME_FOR_NOW";

/**
 * A prompt value as the models should see it: the placeholder resolves to nothing.
 *
 * The marker has to be a real stored value so it shows up in the settings form, but it is a note to
 * the maintainer, not content — injecting "TBD_IGNORE_ME_FOR_NOW" as an author's note, or sending it
 * to an image model as a negative prompt, would actively degrade output. Every accessor that feeds a
 * provider goes through this; the settings UI deliberately does not, so the field stays findable.
 */
export function promptValue(raw: unknown): string {
  const s = String(raw ?? "");
  return s.trim() === TBD ? "" : s;
}

export interface PromptFieldDef {
  /** Settings key (also the `data-field` value the Reset button carries). */
  key: string;
  /** i18n key for the field's label. */
  label: string;
  /** i18n key for the explanatory note under the label. */
  hint: string;
  /** The default this field ships with, and what Reset restores. */
  default: string;
  rows: number;
  maxLength: number;
}

/**
 * The four image generators, mirrored from `media/config.ts` on purpose: importing IMAGE_KINDS from
 * there would make this module depend on the media layer, and the media layer needs its defaults
 * from here. Four literals are the cheaper coupling.
 */
const IMAGE_KIND_IDS = ["image", "portrait", "token", "map"] as const;

/** Each generator's own defaults: a portrait, a token and a map want different instructions. */
const IMAGE_DEFAULTS: Record<
  (typeof IMAGE_KIND_IDS)[number],
  { positive: string; negative: string; expand: string }
> = {
  image: {
    positive: SCENE_STYLE_DEFAULT,
    negative: SCENE_NEGATIVE_DEFAULT,
    expand: IMAGE_EXPAND_SYSTEM_PROMPT,
  },
  portrait: {
    positive: PORTRAIT_STYLE_DEFAULT,
    negative: PORTRAIT_NEGATIVE_DEFAULT,
    expand: PORTRAIT_EXPAND_PROMPT,
  },
  token: {
    positive: TOKEN_STYLE_DEFAULT,
    negative: TOKEN_NEGATIVE_DEFAULT,
    expand: TOKEN_EXPAND_PROMPT,
  },
  map: {
    positive: MAP_DEFAULT_POSITIVE,
    negative: MAP_NEGATIVE_DEFAULT,
    expand: MAP_EXPAND_PROMPT,
  },
};

function imageFields(): PromptFieldDef[] {
  return IMAGE_KIND_IDS.flatMap((kind) => [
    {
      key: `${kind}.positive`,
      label: "NOODLR.Media.ImagePositive.Name",
      hint: "NOODLR.Media.ImagePositive.Hint",
      default: IMAGE_DEFAULTS[kind].positive,
      rows: 2,
      maxLength: 2000,
    },
    {
      key: `${kind}.negative`,
      label: "NOODLR.Media.ImageNegative.Name",
      hint: "NOODLR.Media.ImageNegative.Hint",
      default: IMAGE_DEFAULTS[kind].negative,
      rows: 2,
      maxLength: 2000,
    },
    {
      key: `${kind}.systemPrompt`,
      label: "NOODLR.Media.ImageSystemPrompt.Name",
      hint: "NOODLR.Media.ImageSystemPrompt.Hint",
      default: IMAGE_DEFAULTS[kind].expand,
      rows: 3,
      maxLength: 8000,
    },
  ]);
}

const TEXT_FIELDS: PromptFieldDef[] = [
  {
    key: SETTINGS.chatSystemPrompt,
    label: "NOODLR.Settings.ChatPromptLegend",
    hint: "NOODLR.Settings.ChatPromptHint",
    default: DM_SYSTEM_PROMPT,
    rows: 14,
    maxLength: SYSTEM_PROMPT_MAX_LENGTH,
  },
  {
    key: SETTINGS.playersSystemPrompt,
    label: "NOODLR.Settings.PlayersPrompt.Name",
    hint: "NOODLR.Settings.PlayersPrompt.Hint",
    default: PLAYERS_SYSTEM_PROMPT,
    rows: 10,
    maxLength: SYSTEM_PROMPT_MAX_LENGTH,
  },
  {
    key: SETTINGS.adjudicationPrompt,
    label: "NOODLR.Settings.AdjudicationPrompt.Name",
    hint: "NOODLR.Settings.AdjudicationPrompt.Hint",
    default: GM_ADJUDICATION_PROMPT,
    rows: 8,
    maxLength: SYSTEM_PROMPT_MAX_LENGTH,
  },
  {
    key: SETTINGS.authorNote,
    label: "NOODLR.Prompt.AuthorNote.Name",
    hint: "NOODLR.Prompt.AuthorNote.Hint",
    default: DEFAULT_AUTHOR_NOTE,
    rows: 3,
    maxLength: 4000,
  },
  {
    key: SETTINGS.postHistory,
    label: "NOODLR.Prompt.PostHistory.Name",
    hint: "NOODLR.Prompt.PostHistory.Hint",
    default: DEFAULT_POST_HISTORY,
    rows: 3,
    maxLength: 4000,
  },
  {
    key: SETTINGS.combatReminder,
    label: "NOODLR.Prompt.CombatReminder.Name",
    hint: "NOODLR.Prompt.CombatReminder.Hint",
    default: DEFAULT_COMBAT_REMINDER,
    rows: 3,
    maxLength: 4000,
  },
];

/** Video, music and speech prompt fields (keys mirror MEDIA_SETTINGS; literal to avoid a cycle). */
const MEDIA_FIELDS: PromptFieldDef[] = [
  {
    key: "video.positive",
    label: "NOODLR.Media.ImagePositive.Name",
    hint: "NOODLR.Media.VideoPositive.Hint",
    default: VIDEO_STYLE_DEFAULT,
    rows: 2,
    maxLength: 2000,
  },
  {
    key: "video.negative",
    label: "NOODLR.Media.ImageNegative.Name",
    hint: "NOODLR.Media.VideoNegative.Hint",
    default: VIDEO_NEGATIVE_DEFAULT,
    rows: 2,
    maxLength: 2000,
  },
  {
    key: "video.systemPrompt",
    label: "NOODLR.Media.ImageSystemPrompt.Name",
    hint: "NOODLR.Media.VideoSystemPrompt.Hint",
    default: VIDEO_EXPAND_PROMPT,
    rows: 3,
    maxLength: 8000,
  },
  {
    key: "music.style",
    label: "NOODLR.Media.MusicStyle.Name",
    hint: "NOODLR.Media.MusicStyle.Hint",
    default: MUSIC_STYLE_DEFAULT,
    rows: 2,
    maxLength: 2000,
  },
  {
    key: "tts.instructions",
    label: "NOODLR.Media.TtsInstructions.Name",
    hint: "NOODLR.Media.TtsInstructions.Hint",
    default: TTS_INSTRUCTIONS_DEFAULT,
    rows: 3,
    maxLength: 4000,
  },
  {
    key: "tts.narratorInstructions",
    label: "NOODLR.Media.TtsInstructions.Name",
    hint: "NOODLR.Media.NarratorInstructions.Hint",
    default: NARRATOR_INSTRUCTIONS_DEFAULT,
    rows: 3,
    maxLength: 4000,
  },
];

/** Every prompt field, keyed by settings key. */
export const PROMPT_FIELDS: Record<string, PromptFieldDef> = Object.fromEntries(
  [...TEXT_FIELDS, ...imageFields(), ...MEDIA_FIELDS].map((f) => [f.key, f]),
);

/** The shipped default for a prompt field ("" for an unknown key). */
export function promptDefault(key: string): string {
  return PROMPT_FIELDS[key]?.default ?? "";
}

/**
 * View model for rendering one prompt field (label, hint, current value, Reset target).
 * `value` is read verbatim — an empty field renders empty, which is now a meaningful state.
 */
export function promptFieldView(key: string): {
  key: string;
  label: string;
  hint: string;
  value: string;
  rows: number;
  maxLength: number;
} {
  const def = PROMPT_FIELDS[key];
  const value = String(game.settings.get(MODULE_ID, key) ?? "");
  return {
    key,
    label: def ? game.i18n.localize(def.label) : key,
    hint: def ? game.i18n.localize(def.hint) : "",
    value,
    rows: def?.rows ?? 3,
    maxLength: def?.maxLength ?? 4000,
  };
}

/**
 * One-time migration for worlds created under the old convention.
 *
 * Under the old rules an empty setting meant "use the embedded default", and the settings form saved
 * every field on every Save — so most existing worlds have explicit empty strings stored for prompts
 * the user never touched. Reading those verbatim (the new rule) would silently strip the DM prompt.
 * Since "deliberately empty" wasn't expressible before this change, treating every empty field as
 * "never set" is safe exactly once.
 */
export async function seedPromptDefaults(): Promise<void> {
  if (!isPrimaryGM()) return;
  try {
    if (game.settings.get(MODULE_ID, SETTINGS.promptDefaultsSeeded)) return;
  } catch {
    return;
  }
  let seeded = 0;
  for (const def of Object.values(PROMPT_FIELDS)) {
    try {
      const cur = String(game.settings.get(MODULE_ID, def.key) ?? "");
      if (cur.trim() === "") {
        await game.settings.set(MODULE_ID, def.key, def.default);
        seeded++;
      }
    } catch (err) {
      warn(`could not seed the default for prompt field "${def.key}":`, err);
    }
  }
  await game.settings.set(MODULE_ID, SETTINGS.promptDefaultsSeeded, true);
  if (seeded > 0) warn(`seeded ${seeded} prompt field default(s) for this world`);
}

/**
 * Replace the retired `TBD` placeholder with the field's real default, wherever a world still
 * stores it. Only an exact placeholder is touched — anything a GM wrote stays — so this is safe to
 * run on every load and needs no "done" flag. Primary GM only (world-setting writes).
 */
export async function replacePlaceholderPrompts(): Promise<void> {
  if (!isPrimaryGM()) return;
  let replaced = 0;
  for (const def of Object.values(PROMPT_FIELDS)) {
    try {
      const cur = String(game.settings.get(MODULE_ID, def.key) ?? "");
      if (cur.trim() === TBD && def.default && def.default !== TBD) {
        await game.settings.set(MODULE_ID, def.key, def.default);
        replaced++;
      }
    } catch (err) {
      warn(
        `could not replace the placeholder in prompt field "${def.key}": ${(err as Error)?.message ?? err}`,
      );
    }
  }
  if (replaced > 0) warn(`filled ${replaced} prompt field(s) that still held the old placeholder`);
}

/**
 * Move a field still holding a retired shipped default, word for word, onto the current default.
 * Text the GM edited is never touched: only an exact match to a default we shipped and replaced.
 * Primary GM; runs every load and is a no-op once a world has moved on.
 */
export async function retireOldDefaults(): Promise<void> {
  if (!isPrimaryGM()) return;
  for (const [key, olds] of Object.entries(RETIRED_PROMPT_DEFAULTS)) {
    const def = PROMPT_FIELDS[key];
    if (!def) continue;
    try {
      const cur = String(game.settings.get(MODULE_ID, key) ?? "").trim();
      if (olds.some((o) => o.trim() === cur) && cur !== def.default.trim()) {
        await game.settings.set(MODULE_ID, key, def.default);
        warn(`updated the untouched default of prompt field "${key}" to the new default`);
      }
    } catch (err) {
      warn(
        `could not update the default of prompt field "${key}": ${(err as Error)?.message ?? err}`,
      );
    }
  }
}
