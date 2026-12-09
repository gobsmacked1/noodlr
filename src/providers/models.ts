// Live model-list retrieval for the config UI. OpenRouter's model catalog is public
// (no API key required), so we can offer autocomplete suggestions without ever touching a
// stored key. Results are cached for the session to avoid refetching on every window open.

import { OPENROUTER_BASE } from "./types";

// Cache per (modality|sort) so each feature's filtered list is fetched once per session.
const cache = new Map<string, string[]>();
const inFlight = new Map<string, Promise<string[]>>();

/**
 * Fetch OpenRouter model ids filtered server-side by output modality (and sorted).
 *
 * The full catalog is ~343 text models, which is overwhelming when picking, say, a TTS or
 * image model. OpenRouter supports server-side filtering via `output_modalities` — verified
 * values: text, image, audio (music), embeddings, speech (TTS), transcription (STT), rerank,
 * video — so each feature only offers viable slugs. Server-side `sort` order is preserved
 * (we don't re-sort) so "newest" / "context-high-to-low" surface the best options first.
 *
 * The catalog is public (no key), so this never touches a stored key. Returns [] on any
 * failure — never throws.
 */
export async function fetchOpenRouterModels(modality = "text", sort = "newest"): Promise<string[]> {
  const key = `${modality}|${sort}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const pending = inFlight.get(key);
  if (pending) return pending;

  const p = (async () => {
    try {
      const url = new URL(`${OPENROUTER_BASE}/models`);
      url.searchParams.set("output_modalities", modality);
      url.searchParams.set("sort", sort);
      const res = await fetch(url.toString(), { headers: { Accept: "application/json" } });
      if (!res.ok) return [];
      const json = await res.json();
      const list = Array.isArray(json?.data) ? json.data : [];
      const ids = list
        .map((m: any) => (typeof m?.id === "string" ? m.id : ""))
        .filter((id: string) => id.length > 0);
      cache.set(key, ids);
      return ids;
    } catch {
      return [];
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, p);
  return p;
}

// Cache of model id -> context window length (real tokens), from the full OpenRouter catalog.
let contextLenCache: Map<string, number> | null = null;

/**
 * Look up a model's context window (max tokens) from OpenRouter's public catalog. Used to warn
 * when the configured context budget exceeds what the chosen model can actually accept. Returns
 * undefined when the model is unknown or the catalog is unreachable (caller then stays silent).
 * Public catalog — never touches a stored key. Never throws.
 */
export async function fetchOpenRouterContextLength(modelId: string): Promise<number | undefined> {
  const id = modelId.trim();
  if (!id) return undefined;
  try {
    if (!contextLenCache) {
      const res = await fetch(`${OPENROUTER_BASE}/models`, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) return undefined;
      const json = await res.json();
      const list = Array.isArray(json?.data) ? json.data : [];
      contextLenCache = new Map();
      for (const m of list) {
        const len = Number(m?.context_length ?? m?.top_provider?.context_length);
        if (!Number.isFinite(len) || len <= 0) continue;
        for (const key of [m?.id, m?.canonical_slug]) {
          if (typeof key === "string" && key && !contextLenCache.has(key))
            contextLenCache.set(key, len);
        }
      }
    }
    return contextLenCache.get(id);
  } catch {
    return undefined;
  }
}

// Cache the full speech-model objects (they carry per-model `supported_voices`).
let speechModelsCache: any[] | null = null;

/**
 * Fetch the voice names an OpenRouter TTS model actually supports (from the model's
 * `supported_voices` metadata — e.g. mai-voice-2 → ["en-US-Harper:MAI-Voice-2", ...]).
 * Returns [] when the model is unknown or has none listed (caller decides on a fallback).
 * Public catalog — never touches a stored key. Never throws.
 */
export async function fetchOpenRouterVoices(modelId: string): Promise<string[]> {
  const id = modelId.trim();
  if (!id) return [];
  try {
    if (!speechModelsCache) {
      const url = new URL(`${OPENROUTER_BASE}/models`);
      url.searchParams.set("output_modalities", "speech");
      const res = await fetch(url.toString(), { headers: { Accept: "application/json" } });
      if (!res.ok) return [];
      const json = await res.json();
      speechModelsCache = Array.isArray(json?.data) ? json.data : [];
    }
    const m = (speechModelsCache ?? []).find((x: any) => x?.id === id || x?.canonical_slug === id);
    const voices = m?.supported_voices;
    return Array.isArray(voices)
      ? voices.filter((v: unknown): v is string => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

// ---- Prices ----------------------------------------------------------------------------------

const PRICE_MODALITIES = [
  "text",
  "image",
  "speech",
  "audio",
  "transcription",
  "embeddings",
  "rerank",
  "video",
];
let priceTable: Promise<Map<string, string>> | null = null;

/** USD per token -> "$1.50" per million tokens. */
function perMillion(v: unknown): string | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  const m = n * 1e6;
  return `$${m >= 100 ? m.toFixed(0) : m >= 0.01 ? m.toFixed(2) : m.toPrecision(2)}`;
}

/**
 * One line of OpenRouter's list price for a model ("in $0.25 · out $1.50 /1M tokens"), from a
 * `/models` entry's `pricing`. Zero everywhere is NOT "free" (music and video list $0 there and
 * bill elsewhere) unless the slug is a `:free` variant.
 */
export function formatPricing(id: string, pricing: any): string {
  const parts: string[] = [];
  const add = (label: string, v: unknown) => {
    const p = perMillion(v);
    if (p) parts.push(`${label} ${p}`);
  };
  add("in", pricing?.prompt);
  add("out", pricing?.completion);
  add("audio in", pricing?.audio);
  add("image out", pricing?.image_output);
  const perRequest = Number(pricing?.request);
  const tail =
    Number.isFinite(perRequest) && perRequest > 0 ? ` + $${perRequest.toFixed(4)}/request` : "";
  if (parts.length) return `${parts.join(" · ")} /1M tokens${tail}`;
  if (tail) return tail.slice(3);
  return id.endsWith(":free") ? "free" : "";
}

/**
 * Video models bill per second of output; their cheapest listed rate, e.g. "from $0.08/s". The
 * catalog lists it two ways: `cents_per_second_output_*` (cents) and `duration_seconds_*` (dollars).
 */
export function videoPrice(m: any): string {
  const perSecond: number[] = [];
  const perToken: number[] = [];
  for (const [k, v] of Object.entries(m?.pricing_skus ?? {})) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) continue;
    if (k.startsWith("cents_per_second_output") || k.startsWith("cents_per_video_output_second")) {
      perSecond.push(n / 100);
    } else if (k.startsWith("duration_seconds")) perSecond.push(n);
    else if (k.startsWith("video_tokens")) perToken.push(n);
  }
  if (perSecond.length) return `from $${Math.min(...perSecond).toFixed(2)}/s`;
  // Seedance bills per video token; a clip's token count is not listed, so show the token rate.
  if (perToken.length) return `video ${perMillion(Math.min(...perToken))} /1M tokens`;
  return "";
}

/**
 * OpenRouter list prices by model id, across every catalog noodlr picks from. Fetched once per
 * session; an empty map when the catalogs can't be read. Never rejects.
 */
export function fetchOpenRouterPrices(): Promise<Map<string, string>> {
  priceTable ??= (async () => {
    const out = new Map<string, string>();
    try {
      for (const modality of PRICE_MODALITIES) {
        const res = await fetch(`${OPENROUTER_BASE}/models?output_modalities=${modality}`, {
          headers: { Accept: "application/json" },
        });
        if (!res.ok) continue;
        const json = await res.json();
        for (const m of Array.isArray(json?.data) ? json.data : []) {
          if (typeof m?.id !== "string" || out.has(m.id)) continue;
          const label = formatPricing(m.id, m.pricing);
          if (label) out.set(m.id, label);
        }
      }
      for (const [id, m] of await mediaCatalog("videos")) {
        const label = videoPrice(m);
        if (label) out.set(id, label);
      }
    } catch {
      priceTable = null;
    }
    return out;
  })();
  return priceTable;
}

/** Model ids as picker rows, each with its OpenRouter list price when one is known. */
export async function withPrices(ids: string[]): Promise<{ value: string; detail?: string }[]> {
  const prices = await fetchOpenRouterPrices();
  return ids.map((value) => ({ value, detail: prices.get(value) || undefined }));
}

const mediaCatalogs = new Map<string, Promise<Map<string, any>>>();

/**
 * One model's entry from OpenRouter's public `GET /images/models` or `/videos/models` catalog
 * (supported aspect ratios, resolutions, durations…), or null when the model or the catalog is
 * unavailable. Fetched once per session per catalog. Never throws.
 */
export async function fetchOpenRouterMediaModel(
  catalog: "images" | "videos",
  modelId: string,
): Promise<any | null> {
  const id = modelId.trim();
  if (!id) return null;
  return (await mediaCatalog(catalog)).get(id) ?? null;
}

/**
 * Model ids from OpenRouter's `/images/models` — the catalog for the `/images` route the image
 * generators actually call. `withReferences` keeps only models that accept a starting image
 * (`input_references`), which the Portrait and Token editors can send. Never throws.
 */
export async function fetchOpenRouterImageModelIds(
  need: "any" | "references" | "transparency" = "any",
): Promise<string[]> {
  const out: string[] = [];
  for (const [id, m] of await mediaCatalog("images")) {
    if (need === "references" && !m?.supported_parameters?.input_references) continue;
    if (need === "transparency" && !transparencyOf(m).transparent) continue;
    out.push(id);
  }
  return out;
}

export interface ImageTransparency {
  /** The model's `background` parameter offers "transparent": real alpha, not a painted one. */
  transparent: boolean;
  /** Its `output_format` values ([] when it lists none and picks its own). */
  formats: string[];
}

function transparencyOf(m: any): ImageTransparency {
  const p = m?.supported_parameters ?? {};
  const values = (x: any): string[] => (Array.isArray(x?.values) ? x.values.map(String) : []);
  return {
    transparent: values(p.background).includes("transparent"),
    formats: values(p.output_format),
  };
}

/** Whether an OpenRouter image model can return a real transparent background; false when unknown. */
export async function imageModelTransparency(modelId: string): Promise<ImageTransparency> {
  return transparencyOf(await fetchOpenRouterMediaModel("images", modelId));
}

/** Whether an OpenRouter image model accepts a starting image; false when unknown. */
export async function imageModelTakesReferences(modelId: string): Promise<boolean> {
  const m = await fetchOpenRouterMediaModel("images", modelId);
  return Boolean(m?.supported_parameters?.input_references);
}

function mediaCatalog(catalog: "images" | "videos"): Promise<Map<string, any>> {
  let pending = mediaCatalogs.get(catalog);
  if (!pending) {
    pending = (async () => {
      const map = new Map<string, any>();
      try {
        const res = await fetch(`${OPENROUTER_BASE}/${catalog}/models`, {
          headers: { Accept: "application/json" },
        });
        if (!res.ok) throw new Error(String(res.status));
        const json = await res.json();
        for (const m of Array.isArray(json?.data) ? json.data : []) {
          if (typeof m?.id === "string") map.set(m.id, m);
        }
      } catch {
        mediaCatalogs.delete(catalog);
      }
      return map;
    })();
    mediaCatalogs.set(catalog, pending);
  }
  return pending;
}

interface SpeechModelInfo {
  /** Request parameters it accepts (`voice`, `speed`, `instructions`, …). */
  params: Set<string>;
  /** Its `response_format` values (`mp3`, `wav`, `pcm`); [] when it lists none. */
  formats: string[];
}

let speechCatalog: Promise<Map<string, SpeechModelInfo>> | null = null;

/** OpenRouter's public `GET /audio/speech/models`, fetched once per session. Never rejects. */
function speechModels(): Promise<Map<string, SpeechModelInfo>> {
  speechCatalog ??= (async () => {
    const map = new Map<string, SpeechModelInfo>();
    try {
      const res = await fetch(`${OPENROUTER_BASE}/audio/speech/models`, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) throw new Error(String(res.status));
      const json = await res.json();
      for (const m of Array.isArray(json?.data) ? json.data : []) {
        if (typeof m?.id !== "string") continue;
        const params = new Set<string>();
        const formats: string[] = [];
        for (const om of Array.isArray(m?.output_modalities) ? m.output_modalities : []) {
          const sp = om?.supported_parameters ?? {};
          for (const name of Object.keys(sp)) params.add(name);
          for (const f of Array.isArray(sp.response_format?.values)
            ? sp.response_format.values
            : []) {
            if (!formats.includes(String(f))) formats.push(String(f));
          }
        }
        map.set(m.id, { params, formats });
      }
    } catch {
      speechCatalog = null;
    }
    return map;
  })();
  return speechCatalog;
}

/**
 * The request parameters an OpenRouter speech model accepts (`voice`, `speed`, `instructions`, …).
 * Empty set when the model is unknown or the catalog can't be read — callers treat that as "send
 * only the basics". Never throws.
 */
export async function fetchOpenRouterSpeechParams(modelId: string): Promise<Set<string>> {
  return (await speechModels()).get(modelId.trim())?.params ?? new Set();
}

/** A speech model's `response_format` values; [] when unknown. */
export async function fetchOpenRouterSpeechFormats(modelId: string): Promise<string[]> {
  return (await speechModels()).get(modelId.trim())?.formats ?? [];
}

/**
 * Formats every player's browser plays as-is. Raw `pcm` is not one: it has no header, and its
 * sample rate differs by provider (24 kHz for most, 44.1 kHz for HeyGen), so it cannot be wrapped
 * safely without guessing.
 */
export const PLAYABLE_SPEECH_FORMATS = ["mp3", "wav"] as const;

/**
 * OpenRouter speech models that can return a playable format (2026-12-09: 44 of 46; HeyGen's two
 * return raw PCM only). Models that list no formats are kept — the request will say if they fail.
 */
export async function fetchOpenRouterSpeechModelIds(): Promise<string[]> {
  const out: string[] = [];
  for (const [id, info] of await speechModels()) {
    if (
      !info.formats.length ||
      info.formats.some((f) => (PLAYABLE_SPEECH_FORMATS as readonly string[]).includes(f))
    ) {
      out.push(id);
    }
  }
  return out;
}

/**
 * Best-effort model list from a custom OpenAI-compatible endpoint (`GET {base}/models`).
 * Uses the supplied key if provided. Returns [] on any failure — never throws.
 */
export async function fetchCustomModels(baseUrl: string, apiKey?: string): Promise<string[]> {
  const base = baseUrl.trim().replace(/\/+$/, "");
  if (!base) return [];
  try {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (apiKey && apiKey.trim()) headers["Authorization"] = `Bearer ${apiKey.trim()}`;
    const res = await fetch(`${base}/models`, { headers });
    if (!res.ok) return [];
    const json = await res.json();
    const list = Array.isArray(json?.data) ? json.data : [];
    return list
      .map((m: any) => (typeof m?.id === "string" ? m.id : ""))
      .filter((id: string) => id.length > 0)
      .sort((a: string, b: string) => a.localeCompare(b));
  } catch {
    return [];
  }
}
