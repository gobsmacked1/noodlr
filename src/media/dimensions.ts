// Mapping the size a GM picked to what a generation model actually accepts. OpenRouter's media
// models mostly take an aspect ratio and a resolution tier, not pixels (2026-12: 66 of 67 image
// models list `aspect_ratio`, 4 list `size`), and providers that do take pixels reject them
// combined with a ratio. Video models list their exact durations, ratios and resolutions.
// Pure functions; the catalog entry is fetched by the caller.

/** OpenRouter's normalized ratios, used when a model's own list is unknown. */
export const STANDARD_ASPECTS = [
  "1:1",
  "2:3",
  "3:2",
  "3:4",
  "4:3",
  "4:5",
  "5:4",
  "9:16",
  "16:9",
  "21:9",
];

const TIER_PX: Record<string, number> = { "512": 512, "1K": 1024, "2K": 2048, "4K": 4096 };

function ratioOf(aspect: string): number | null {
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(aspect.trim());
  if (!m) return null;
  const r = Number(m[1]) / Number(m[2]);
  return Number.isFinite(r) && r > 0 ? r : null;
}

/** The listed ratio closest to width:height (by log distance, so 2:1 and 1:2 are symmetric). */
export function nearestAspect(width: number, height: number, options: string[]): string | null {
  const target = Math.log(width / height);
  let best: string | null = null;
  let bestD = Infinity;
  for (const a of options) {
    const r = ratioOf(a);
    if (r === null) continue;
    const d = Math.abs(Math.log(r) - target);
    if (d < bestD) {
      best = a;
      bestD = d;
    }
  }
  return best;
}

/** The listed resolution tier ("512", "1K"…) closest to the long side; unknown tiers are skipped. */
export function nearestTier(longSide: number, options: string[]): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const t of options) {
    const px = TIER_PX[t];
    if (!px) continue;
    const d = Math.abs(Math.log(px / longSide));
    if (d < bestD) {
      best = t;
      bestD = d;
    }
  }
  return best;
}

function enumValues(param: any): string[] {
  return Array.isArray(param?.values) ? param.values.map(String) : [];
}

/**
 * The size fields for an OpenRouter image request from a "WxH" preset and the model's catalog entry
 * (null when unknown): `aspect_ratio` (+ `resolution` when the model lists tiers), or explicit
 * `size` only for a model that takes pixels and no ratio.
 */
export function openRouterImageSize(size: string, model: any | null): Record<string, string> {
  const m = /^(\d+)\s*[x×]\s*(\d+)$/i.exec(size.trim());
  if (!m) return {};
  const w = Number(m[1]);
  const h = Number(m[2]);
  const params = model?.supported_parameters ?? {};
  const aspects = enumValues(params.aspect_ratio).filter((a) => a !== "auto");
  if (model && !params.aspect_ratio && params.size) return { size: `${w}x${h}` };
  const out: Record<string, string> = {};
  const aspect = nearestAspect(w, h, aspects.length ? aspects : STANDARD_ASPECTS);
  if (aspect) out.aspect_ratio = aspect;
  const tier = nearestTier(Math.max(w, h), enumValues(params.resolution));
  if (tier) out.resolution = tier;
  return out;
}

function nearestNumber(n: number, options: number[]): number {
  return options.reduce((best, o) => (Math.abs(o - n) < Math.abs(best - n) ? o : best), options[0]);
}

export interface VideoRequest {
  duration: number;
  aspect: string;
  resolution: string;
  /** What changed to fit the model, for the GM ("8 s instead of 12 s"); empty when nothing did. */
  adjusted: string[];
}

/** Snap duration, ratio and resolution to what the video model lists (unchanged when unknown). */
export function fitVideoRequest(
  want: { duration: number; aspect: string; resolution: string },
  model: any | null,
): VideoRequest {
  const out: VideoRequest = { ...want, adjusted: [] };
  const durations: number[] = (model?.supported_durations ?? [])
    .map(Number)
    .filter((n: number) => Number.isFinite(n) && n > 0);
  if (durations.length && !durations.includes(want.duration)) {
    out.duration = nearestNumber(want.duration, durations);
    out.adjusted.push(`${out.duration} s instead of ${want.duration} s`);
  }
  const aspects: string[] = (model?.supported_aspect_ratios ?? []).map(String);
  if (aspects.length && !aspects.includes(want.aspect)) {
    const r = ratioOf(want.aspect);
    const near = r ? nearestAspect(r, 1, aspects) : aspects[0];
    if (near) {
      out.aspect = near;
      out.adjusted.push(`${near} instead of ${want.aspect}`);
    }
  }
  const resolutions: string[] = (model?.supported_resolutions ?? []).map(String);
  if (resolutions.length && !resolutions.includes(want.resolution)) {
    out.resolution = resolutions[0];
    out.adjusted.push(`${out.resolution} instead of ${want.resolution}`);
  }
  return out;
}
