// Video (text-to-video) generation. OpenRouter's /videos endpoint is ASYNCHRONOUS: POST returns
// a job { id, polling_url, status }, which we poll until status=completed, then read the finished
// clip URL from `unsigned_urls[0]`. Verified against OpenRouter's video-generation API schema
// (statuses: pending | in_progress | completed | failed | cancelled | expired).

import { getFeatureConfig } from "../providers/config";
import { isConfigured, resolveBaseUrl } from "../providers/types";

export class VideoError extends Error {}

export interface GeneratedVideo {
  /** The downloaded video bytes (fetched with auth). Save these locally to display/broadcast. */
  blob: Blob;
  /** The source URL the bytes came from (for reference/logging). */
  url: string;
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return "";
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Resolve a (possibly relative) polling URL against the API origin. */
function resolvePollUrl(base: string, job: { polling_url?: string; id?: string }): string {
  const p = job.polling_url || `/api/v1/videos/${job.id ?? ""}`;
  if (/^https?:\/\//i.test(p)) return p;
  try {
    const origin = new URL(base).origin;
    return origin + (p.startsWith("/") ? p : `/${p}`);
  } catch {
    return `${base}/videos/${job.id ?? ""}`;
  }
}

interface VideoJob {
  id?: string;
  polling_url?: string;
  status?: string;
  unsigned_urls?: string[];
  error?: string;
}

const TERMINAL = new Set(["completed", "failed", "cancelled", "expired"]);

/** Consecutive transient poll failures tolerated before giving up on a job. */
const MAX_POLL_FAILURES = 5;

/**
 * Generate a video from a text prompt. Submits, then polls (6 s cadence, 20-minute cap) until the
 * clip is ready, then downloads it. Returns the clip's bytes. Throws VideoError on failure/timeout.
 */
export async function generateVideo(
  prompt: string,
  opts: {
    duration?: number;
    resolution?: string;
    aspect?: string;
    seed?: number;
    signal?: AbortSignal;
    onStatus?: (status: string) => void;
  } = {},
): Promise<GeneratedVideo> {
  const cfg = getFeatureConfig("video");
  if (!isConfigured(cfg)) throw new VideoError("Video provider is not configured.");
  const base = resolveBaseUrl(cfg);

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (cfg.apiKey.trim()) headers["Authorization"] = `Bearer ${cfg.apiKey.trim()}`;

  const body: Record<string, unknown> = { model: cfg.model, prompt };
  if (opts.duration && opts.duration > 0) body.duration = opts.duration;
  if (opts.resolution) body.resolution = opts.resolution;
  if (opts.aspect) body.aspect_ratio = opts.aspect;
  if (typeof opts.seed === "number" && opts.seed >= 0) body.seed = opts.seed;

  const res = await fetch(`${base}/videos`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: opts.signal,
  });
  if (!res.ok) throw new VideoError(`Video error (${res.status}): ${await safeText(res)}`);

  let job: VideoJob = await res.json();
  const pollUrl = resolvePollUrl(base, job);
  // Real generations routinely take 5–6 minutes (some longer), so poll patiently for up to 20
  // minutes rather than giving up at 5 while OpenRouter is still rendering.
  const deadline = Date.now() + 20 * 60 * 1000;

  // The poll carries our key, so it only goes to the API host (the spec says `polling_url` is
  // OpenRouter's own regional host; anything else is not ours to send a bearer token to).
  if (!isApiHost(pollUrl, base)) {
    throw new VideoError(`Refusing to poll a video job on an unexpected host: ${pollUrl}`);
  }
  let pollFailures = 0;
  while (job?.status && !TERMINAL.has(job.status)) {
    if (Date.now() > deadline) throw new VideoError("Video generation timed out after 20 minutes.");
    opts.onStatus?.(job.status);
    await sleep(6000);
    // A paid job keeps rendering whatever happens to one poll: a 429/5xx or a dropped connection
    // is retried (up to a few in a row); only an answer that says the job is not ours stops it.
    let pr: Response;
    try {
      pr = await fetch(pollUrl, { headers, signal: opts.signal });
    } catch (err) {
      if ((err as Error)?.name === "AbortError" || ++pollFailures > MAX_POLL_FAILURES) throw err;
      continue;
    }
    if (!pr.ok) {
      const transient = pr.status === 429 || pr.status >= 500;
      if (!transient || ++pollFailures > MAX_POLL_FAILURES) {
        throw new VideoError(`Video poll error (${pr.status}): ${await safeText(pr)}`);
      }
      continue;
    }
    pollFailures = 0;
    job = await pr.json();
  }

  if (job?.status !== "completed") {
    throw new VideoError(`Video ${job?.status ?? "failed"}${job?.error ? `: ${job.error}` : ""}`);
  }
  // The clip URL usually points back to OpenRouter's own API (…/videos/{id}/content), which
  // REQUIRES the bearer token to download — a plain fetch returns a 401 JSON body. Fall back to
  // the content endpoint if no unsigned URL is present.
  const downloadUrl =
    (Array.isArray(job.unsigned_urls) ? job.unsigned_urls[0] : undefined) ||
    `${new URL(base).origin}/api/v1/videos/${job.id ?? ""}/content?index=0`;

  // Only attach our key when the download stays on the API host; third-party signed storage URLs
  // must NOT receive the Authorization header.
  const dlHeaders: Record<string, string> = {};
  if (cfg.apiKey.trim() && isApiHost(downloadUrl, base)) {
    dlHeaders["Authorization"] = `Bearer ${cfg.apiKey.trim()}`;
  }
  const dl = await fetch(downloadUrl, { headers: dlHeaders, signal: opts.signal });
  if (!dl.ok) throw new VideoError(`Video download failed (${dl.status}): ${await safeText(dl)}`);
  const blob = await dl.blob();
  if (blob.size < 1024) {
    // A sub-1KB "video" is almost certainly an error payload, not a clip.
    throw new VideoError(
      `Video download returned ${blob.size} bytes (likely an error, not a clip).`,
    );
  }
  return { blob, url: String(downloadUrl) };
}

/** True when the download URL is on the same host as the API base, or OpenRouter's API host. */
function isApiHost(downloadUrl: string, base: string): boolean {
  try {
    const dh = new URL(downloadUrl).host;
    const bh = new URL(base).host;
    return dh === bh || /(^|\.)openrouter\.ai$/i.test(dh);
  } catch {
    return /openrouter\.ai\/api\//i.test(downloadUrl);
  }
}
