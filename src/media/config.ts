// Media feature settings (TTS, Image, Transcription/push-to-log) registration + typed
// accessors. Provider config (openrouter/custom base+key+model) reuses the shared
// per-feature registration; media-specific options are registered here.

import { MODULE_ID, MEDIA_SETTINGS } from "../constants";
import { MAP_DEFAULT_POSITIVE } from "../prompts";
import { promptDefault, promptValue } from "../prompts/fields";
import { registerFeatureProviderSettings } from "../providers/config";

export { MAP_DEFAULT_POSITIVE };

/** The four image generators. Each carries its own provider + full image-param config. */
export const IMAGE_KINDS = ["image", "portrait", "token", "map"] as const;
export type ImageKind = (typeof IMAGE_KINDS)[number];

export interface ImageKindMeta {
  kind: ImageKind;
  /** Case-insensitive chat trigger word: "Generate <Word>: ...". */
  trigger: string;
  /** Output subfolder under the base media folder ("" = the base folder itself). */
  subfolder: string;
  /** Saved file format (all kinds now output .webp for consistency). */
  ext: "png" | "webp";
  /** Default size ("WxH" from IMAGE_SIZE_PRESETS; "" = model's native size). */
  defaultSize: string;
  /** Default positive/style prompt seeded for this kind (empty for most). */
  defaultPositive?: string;
  /** Keyed generators reuse a per-subject seed/appearance for continuity. */
  keyed: boolean;
  /** Scene-control (dragon menu) icon. */
  icon: string;
}

// The Map generator's default style/scale prefix now lives with all other default prompt text in
// src/prompts/index.ts (re-exported above as MAP_DEFAULT_POSITIVE for existing importers).

export const IMAGE_KIND_META: Record<ImageKind, ImageKindMeta> = {
  image: {
    kind: "image",
    trigger: "image",
    subfolder: "images",
    ext: "webp",
    defaultSize: "1536x640",
    keyed: false,
    icon: "fa-solid fa-image",
  },
  portrait: {
    kind: "portrait",
    trigger: "portrait",
    subfolder: "portraits",
    ext: "webp",
    defaultSize: "896x1192",
    keyed: true,
    icon: "fa-solid fa-user",
  },
  token: {
    kind: "token",
    trigger: "token",
    subfolder: "tokens",
    ext: "webp",
    defaultSize: "512x512",
    keyed: true,
    icon: "fa-solid fa-chess-pawn",
  },
  map: {
    kind: "map",
    trigger: "map",
    subfolder: "maps",
    ext: "webp",
    defaultSize: "1024x1024",
    defaultPositive: MAP_DEFAULT_POSITIVE,
    keyed: false,
    icon: "fa-solid fa-map-location-dot",
  },
};

/**
 * Curated, known-good pixel sizes for image models (paired small/large per aspect ratio).
 * OpenRouter publishes no per-model resolution limits, so rather than guess, we offer this
 * vetted list; the size string is sent verbatim as `size`. The UI also offers a "" (native)
 * option and a free-form custom size for experimentation.
 */
export interface ImageSizePreset {
  /** "WxH" value sent to the model. */
  value: string;
  /** Human label, e.g. "1:1 (Square) - 512 x 512". */
  label: string;
}

export const IMAGE_SIZE_PRESETS: ImageSizePreset[] = [
  { value: "512x512", label: "1:1 (Square) - 512 x 512" },
  { value: "1024x1024", label: "1:1 (Square) - 1024 x 1024" },
  { value: "448x592", label: "3:4 (Portrait) - 448 x 592" },
  { value: "896x1192", label: "3:4 (Portrait) - 896 x 1192" },
  { value: "416x624", label: "2:3 (Portrait) - 416 x 624" },
  { value: "832x1248", label: "2:3 (Portrait) - 832 x 1248" },
  { value: "360x640", label: "9:16 (Tall) - 360 x 640" },
  { value: "768x1344", label: "9:16 (Tall) - 768 x 1344" },
  { value: "624x416", label: "3:2 (Landscape) - 624 x 416" },
  { value: "1248x832", label: "3:2 (Landscape) - 1248 x 832" },
  { value: "592x448", label: "4:3 (Landscape) - 592 x 448" },
  { value: "1192x896", label: "4:3 (Landscape) - 1192 x 896" },
  { value: "640x360", label: "16:9 (Widescreen) - 640 x 360" },
  { value: "1344x768", label: "16:9 (Widescreen) - 1344 x 768" },
  { value: "768x320", label: "21:9 (Ultrawide) - 768 x 320" },
  { value: "1536x640", label: "21:9 (Ultrawide) - 1536 x 640" },
];

/** True when a stored size string is a non-empty value that isn't one of the presets. */
export function isCustomSize(size: string): boolean {
  return size.trim() !== "" && !IMAGE_SIZE_PRESETS.some((p) => p.value === size);
}

/** Validate/normalize a free-form "WxH" (clamped 8..8192/side); "" if unparseable. */
export function normalizeCustomSize(raw: string): string {
  const m = /^\s*(\d+)\s*[x×]\s*(\d+)\s*$/i.exec(String(raw));
  if (!m) return "";
  const clamp = (n: number) => Math.min(8192, Math.max(8, Math.round(n)));
  return `${clamp(Number(m[1]))}x${clamp(Number(m[2]))}`;
}

/** Per-kind image setting key: `${kind}.${field}` (scene kind reuses the legacy "image.*" keys). */
export function imageKey(kind: ImageKind, field: string): string {
  return `${kind}.${field}`;
}

// The Map generator's one-time prompt seed is gone: `seedPromptDefaults()` in prompts/fields.ts now
// seeds EVERY prompt field for upgrading worlds, of which map.positive was only the first case.

/** Re-run getSceneControlButtons on this client (a world setting's onChange fires on every client). */
function refreshControls(): void {
  (globalThis as any).ui?.controls?.render?.({ reset: true });
}

export function registerMediaSettings(): void {
  const M = MEDIA_SETTINGS;

  registerFeatureProviderSettings("tts");
  registerFeatureProviderSettings("transcription");
  registerFeatureProviderSettings("music");
  registerFeatureProviderSettings("video");

  // Media options are rendered in the Noodlr configuration windows (config:false), grouped
  // with their feature so nothing floats free in the native settings list.
  const worldBool = { scope: "world" as const, config: false, type: Boolean };
  const worldStr = { scope: "world" as const, config: false, type: String };
  const worldNum = { scope: "world" as const, config: false, type: Number };

  // --- TTS ---
  game.settings.register(MODULE_ID, M.ttsEnabled, { ...worldBool, default: false });
  game.settings.register(MODULE_ID, M.ttsVoice, { ...worldStr, default: "" });
  game.settings.register(MODULE_ID, M.ttsAutoRead, {
    scope: "client",
    config: false,
    type: Boolean,
    default: false,
  });
  // World scope, unlike autoRead: whether the table shares one set of speakers is a property of the
  // table, not of each browser. Defaults on — a remote table hearing nothing is the worse failure.
  game.settings.register(MODULE_ID, M.ttsBroadcast, { ...worldBool, default: true });
  game.settings.register(MODULE_ID, M.ttsMaxPerHour, {
    name: "NOODLR.Tts.MaxPerHour.Name",
    hint: "NOODLR.Tts.MaxPerHour.Hint",
    scope: "world",
    config: true,
    type: Number,
    default: 120,
  });
  game.settings.register(MODULE_ID, M.ttsCreatureVoices, { ...worldStr, default: "{}" });
  game.settings.register(MODULE_ID, M.ttsReadInCharacter, { ...worldBool, default: false });
  game.settings.register(MODULE_ID, M.ttsReadNarration, { ...worldBool, default: false });
  game.settings.register(MODULE_ID, M.ttsNarratorModel, { ...worldStr, default: "" });
  game.settings.register(MODULE_ID, M.ttsNarratorVoice, { ...worldStr, default: "" });
  game.settings.register(MODULE_ID, M.ttsNarratorInstructions, {
    ...worldStr,
    default: promptDefault(M.ttsNarratorInstructions),
  });
  game.settings.register(MODULE_ID, M.ttsAllowPlayersVoice, {
    ...worldBool,
    default: false,
    onChange: refreshControls,
  });
  game.settings.register(MODULE_ID, M.ttsInstructions, {
    ...worldStr,
    default: promptDefault(M.ttsInstructions),
  });

  // --- Image generators (scene / portrait / token / map) ---
  // Each kind carries a full, independent set of image params + its own provider + ledger.
  // The scene kind ("image") reuses the legacy "image.*" keys for back-compat.
  for (const kind of IMAGE_KINDS) {
    registerFeatureProviderSettings(kind);
    const meta = IMAGE_KIND_META[kind];
    const k = (field: string) => imageKey(kind, field);
    game.settings.register(MODULE_ID, k("systemPrompt"), {
      ...worldStr,
      default: promptDefault(k("systemPrompt")),
    });
    game.settings.register(MODULE_ID, k("expandPrompt"), { ...worldBool, default: true });
    game.settings.register(MODULE_ID, k("steps"), { ...worldNum, default: 20 });
    game.settings.register(MODULE_ID, k("cfg"), { ...worldNum, default: 7.0 });
    game.settings.register(MODULE_ID, k("sampler"), { ...worldStr, default: "Euler a" });
    game.settings.register(MODULE_ID, k("seed"), { ...worldNum, default: -1 });
    game.settings.register(MODULE_ID, k("positive"), {
      ...worldStr,
      default: promptDefault(k("positive")),
    });
    game.settings.register(MODULE_ID, k("negative"), {
      ...worldStr,
      default: promptDefault(k("negative")),
    });
    game.settings.register(MODULE_ID, k("size"), { ...worldStr, default: meta.defaultSize });
    game.settings.register(MODULE_ID, k("persist"), { ...worldBool, default: true });
    game.settings.register(MODULE_ID, k("chatTrigger"), { ...worldBool, default: true });
    game.settings.register(MODULE_ID, k("allowPlayers"), {
      ...worldBool,
      default: false,
      // Portrait / Token also gate the players' editor buttons: show or hide them live.
      onChange: refreshControls,
    });
    game.settings.register(MODULE_ID, k("ledger"), { ...worldStr, default: "{}" });
  }
  // The base media output folder is shared across kinds; per-kind subfolders derive from it.
  //
  // EMPTY, not a literal path: `getMediaFolder()` resolves an empty value to this world's own
  // folder, and a literal registered here could not be world-specific — settings are registered
  // once, and the same default would then be handed to every world on the host.
  game.settings.register(MODULE_ID, M.imageMediaFolder, { ...worldStr, default: "" });
  game.settings.register(MODULE_ID, M.mediaFolderScoped, { ...worldBool, default: false });

  // --- Push-to-log transcription ---
  game.settings.register(MODULE_ID, M.transcriptionEnabled, { ...worldBool, default: false });
  game.settings.register(MODULE_ID, M.pushToLogPostChat, { ...worldBool, default: true });
  game.settings.register(MODULE_ID, M.pushToLogIngest, { ...worldBool, default: true });
  game.settings.register(MODULE_ID, M.pushToLogIngestInterval, { ...worldNum, default: 300 });
  game.settings.register(MODULE_ID, M.pushToLogSegmentSeconds, { ...worldNum, default: 20 });

  // --- Music (text-to-audio) ---
  game.settings.register(MODULE_ID, M.musicEnabled, { ...worldBool, default: false });
  game.settings.register(MODULE_ID, M.musicChatTrigger, { ...worldBool, default: true });
  game.settings.register(MODULE_ID, M.musicAllowPlayers, { ...worldBool, default: false });
  game.settings.register(MODULE_ID, M.musicMinSec, { ...worldNum, default: 15 });
  game.settings.register(MODULE_ID, M.musicMaxSec, { ...worldNum, default: 300 });
  game.settings.register(MODULE_ID, M.musicPlaylist, { ...worldStr, default: "Noodlr Music" });
  game.settings.register(MODULE_ID, M.musicStyle, {
    ...worldStr,
    default: promptDefault(M.musicStyle),
  });
  game.settings.register(MODULE_ID, M.ambientDirector, { ...worldBool, default: false });

  // --- Video (text-to-video, experimental) ---
  game.settings.register(MODULE_ID, M.videoEnabled, { ...worldBool, default: false });
  game.settings.register(MODULE_ID, M.videoChatTrigger, { ...worldBool, default: true });
  game.settings.register(MODULE_ID, M.videoAllowPlayers, { ...worldBool, default: false });
  game.settings.register(MODULE_ID, M.videoDuration, { ...worldNum, default: 8 });
  game.settings.register(MODULE_ID, M.videoResolution, { ...worldStr, default: "720p" });
  game.settings.register(MODULE_ID, M.videoAspect, { ...worldStr, default: "16:9" });
  for (const key of [M.videoPositive, M.videoNegative, M.videoSystemPrompt]) {
    game.settings.register(MODULE_ID, key, { ...worldStr, default: promptDefault(key) });
  }
  game.settings.register(MODULE_ID, M.videoExpandPrompt, { ...worldBool, default: true });
}

export const getReadNarration = () =>
  Boolean(game.settings.get(MODULE_ID, MEDIA_SETTINGS.ttsReadNarration));

/**
 * The Gamemaster narrator as speech options: its model and voice (blank = the assistant's) and its
 * own narration style. Used for the GM co-pilot's replies and the GM's typed narration.
 */
export function getNarratorVoice(): { model?: string; voice?: string; instructions: string } {
  const g = (k: string) => String(game.settings.get(MODULE_ID, k) ?? "").trim();
  return {
    model: g(MEDIA_SETTINGS.ttsNarratorModel) || undefined,
    voice: g(MEDIA_SETTINGS.ttsNarratorVoice) || undefined,
    instructions: promptValue(game.settings.get(MODULE_ID, MEDIA_SETTINGS.ttsNarratorInstructions)),
  };
}

export const getReadInCharacter = () =>
  Boolean(game.settings.get(MODULE_ID, MEDIA_SETTINGS.ttsReadInCharacter));

export const getActorVoiceAllowPlayers = () =>
  Boolean(game.settings.get(MODULE_ID, MEDIA_SETTINGS.ttsAllowPlayersVoice));

export const getAmbientDirector = () =>
  Boolean(game.settings.get(MODULE_ID, MEDIA_SETTINGS.ambientDirector));

export const getTtsInstructions = () =>
  promptValue(game.settings.get(MODULE_ID, MEDIA_SETTINGS.ttsInstructions));

export const getTtsEnabled = () => Boolean(game.settings.get(MODULE_ID, MEDIA_SETTINGS.ttsEnabled));
export const getTranscriptionEnabled = () =>
  Boolean(game.settings.get(MODULE_ID, MEDIA_SETTINGS.transcriptionEnabled));
export const getTtsVoice = () =>
  (game.settings.get(MODULE_ID, MEDIA_SETTINGS.ttsVoice) as string) ?? "";
export const getTtsAutoRead = () =>
  Boolean(game.settings.get(MODULE_ID, MEDIA_SETTINGS.ttsAutoRead));
export const getTtsBroadcast = () =>
  Boolean(game.settings.get(MODULE_ID, MEDIA_SETTINGS.ttsBroadcast));

export const getTtsMaxPerHour = (): number => {
  const n = Number(game.settings.get(MODULE_ID, MEDIA_SETTINGS.ttsMaxPerHour));
  return Number.isFinite(n) && n >= 0 ? n : 120;
};

export function getImageParams(kind: ImageKind = "image"): {
  steps: number;
  cfg: number;
  sampler: string;
  seed: number;
  positive: string;
  negative: string;
  /** "WxH" size sent to the model; "" means send no size (use the model's native default). */
  size: string;
  expand: boolean;
  systemPrompt: string;
} {
  const meta = IMAGE_KIND_META[kind];
  const g = (field: string) => game.settings.get(MODULE_ID, imageKey(kind, field));
  const stored = g("size");
  return {
    steps: Number(g("steps")) || 20,
    cfg: Number(g("cfg")) || 7.0,
    sampler: (g("sampler") as string) || "Euler a",
    seed: Number(g("seed")),
    positive: promptValue(g("positive")),
    negative: promptValue(g("negative")),
    size: typeof stored === "string" ? stored : meta.defaultSize,
    expand: Boolean(g("expandPrompt")),
    systemPrompt: promptValue(g("systemPrompt")),
  };
}

export const getImageChatTrigger = (kind: ImageKind = "image") =>
  Boolean(game.settings.get(MODULE_ID, imageKey(kind, "chatTrigger")));
export const getImageAllowPlayers = (kind: ImageKind = "image") =>
  Boolean(game.settings.get(MODULE_ID, imageKey(kind, "allowPlayers")));
export const getImagePersist = (kind: ImageKind = "image") =>
  Boolean(game.settings.get(MODULE_ID, imageKey(kind, "persist")));

export function getMusicConfig(): {
  enabled: boolean;
  chatTrigger: boolean;
  allowPlayers: boolean;
  minSec: number;
  maxSec: number;
  playlist: string;
  style: string;
} {
  const g = (k: string) => game.settings.get(MODULE_ID, k);
  return {
    enabled: Boolean(g(MEDIA_SETTINGS.musicEnabled)),
    chatTrigger: Boolean(g(MEDIA_SETTINGS.musicChatTrigger)),
    allowPlayers: Boolean(g(MEDIA_SETTINGS.musicAllowPlayers)),
    minSec: Number(g(MEDIA_SETTINGS.musicMinSec)) || 15,
    maxSec: Number(g(MEDIA_SETTINGS.musicMaxSec)) || 300,
    playlist: (g(MEDIA_SETTINGS.musicPlaylist) as string) || "Noodlr Music",
    style: promptValue(g(MEDIA_SETTINGS.musicStyle)),
  };
}

export function getVideoConfig(): {
  enabled: boolean;
  chatTrigger: boolean;
  allowPlayers: boolean;
  duration: number;
  resolution: string;
  aspect: string;
  positive: string;
  negative: string;
  systemPrompt: string;
  expand: boolean;
} {
  const g = (k: string) => game.settings.get(MODULE_ID, k);
  return {
    enabled: Boolean(g(MEDIA_SETTINGS.videoEnabled)),
    chatTrigger: Boolean(g(MEDIA_SETTINGS.videoChatTrigger)),
    allowPlayers: Boolean(g(MEDIA_SETTINGS.videoAllowPlayers)),
    duration: Number(g(MEDIA_SETTINGS.videoDuration)) || 8,
    resolution: (g(MEDIA_SETTINGS.videoResolution) as string) || "720p",
    aspect: (g(MEDIA_SETTINGS.videoAspect) as string) || "16:9",
    positive: promptValue(g(MEDIA_SETTINGS.videoPositive)),
    negative: promptValue(g(MEDIA_SETTINGS.videoNegative)),
    systemPrompt: promptValue(g(MEDIA_SETTINGS.videoSystemPrompt)),
    expand: Boolean(g(MEDIA_SETTINGS.videoExpandPrompt)),
  };
}

export function getPushToLogConfig(): {
  postChat: boolean;
  ingest: boolean;
  ingestInterval: number;
  segmentSeconds: number;
} {
  const g = (k: string) => game.settings.get(MODULE_ID, k);
  return {
    postChat: Boolean(g(MEDIA_SETTINGS.pushToLogPostChat)),
    ingest: Boolean(g(MEDIA_SETTINGS.pushToLogIngest)),
    ingestInterval: Number(g(MEDIA_SETTINGS.pushToLogIngestInterval)) || 300,
    segmentSeconds: Number(g(MEDIA_SETTINGS.pushToLogSegmentSeconds)) || 20,
  };
}
