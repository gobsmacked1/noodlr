// Image generation via OpenAI-compatible /images/generations (OpenRouter or custom,
// incl. Stable-Diffusion-compatible servers). SD-era params (steps, CFG, sampler, seed,
// negative prompt) are sent as extra body fields — ignored by strict OpenAI endpoints,
// consumed by SD-compatible ones. The scene prompt is optionally expanded by the chat
// model using the Image system-prompt override.

import { getFeatureConfig } from "../providers/config";
import { chatCompletion } from "../providers/chat-client";
import { isConfigured, resolveBaseUrl, type FeatureProviderConfig } from "../providers/types";
import { getImageParams, type ImageKind } from "./config";
import { getLedgerEntry } from "./storage";
import { openRouterImageSize } from "./dimensions";
import {
  fetchOpenRouterMediaModel,
  imageModelTakesReferences,
  imageModelTransparency,
} from "../providers/models";
import { STARTING_IMAGE_NOTE, TRANSPARENT_BACKGROUND_NOTE } from "../prompts";

export class ImageError extends Error {}

function authHeaders(cfg: FeatureProviderConfig): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  const key = cfg.apiKey.trim();
  if (key) h["Authorization"] = `Bearer ${key}`;
  return h;
}

/**
 * Expand a short description into a rich generation prompt using the chat model. Shared by the
 * image generators and video. Returns the description unchanged when chat isn't configured, the
 * instruction is empty, or the call fails.
 */
export async function expandPrompt(scene: string, systemPrompt: string): Promise<string> {
  const chatCfg = getFeatureConfig("chat");
  if (!isConfigured(chatCfg)) return scene;
  // The field ships pre-filled and is read verbatim, so an emptied box means "don't rewrite my
  // description" — expansion with no instructions would just paraphrase it at the cost of a call.
  const sys = systemPrompt.trim();
  if (!sys) return scene;
  try {
    const out = await chatCompletion(chatCfg, {
      messages: [
        { role: "system", content: sys },
        { role: "user", content: scene },
      ],
      temperature: 0.7,
      maxTokens: 200,
    });
    return out.trim() || scene;
  } catch {
    return scene;
  }
}

export interface GeneratedImage {
  /** A data: URL (from b64_json) or a remote URL, ready to display. */
  src: string;
  /** The final prompt used (post-expansion, incl. style prefix and any entity anchor). */
  prompt: string;
  /** The concrete seed sent to the provider (-1 means "provider randomized"). */
  seed: number;
  /** Model used. */
  model: string;
  /** The stable appearance/anchor text for the entity, if this was a keyed generation. */
  anchor?: string;
  /** Whether a starting image was actually sent (the model must accept one). */
  usedReference?: boolean;
  /** Whether a real transparent background was requested (tokens, on a model that supports it). */
  transparent?: boolean;
}

/**
 * Generate a scene image from a description. Returns a displayable src + the final prompt,
 * seed, and model so the caller can persist it.
 *
 * Continuity: when `entityKey` is supplied and the ledger already has that entity, we reuse
 * its stored appearance anchor + seed so a recurring character/location keeps a recognizable
 * look. A brand-new keyed entity gets a concrete random seed (not -1) so future reuse is
 * deterministic regardless of whether the provider echoes the seed back.
 */
export async function generateSceneImage(
  sceneDescription: string,
  opts: {
    signal?: AbortSignal;
    entityKey?: string;
    kind?: ImageKind;
    /** The caller already wrote the full subject (e.g. from a character sheet): no expansion. */
    expanded?: boolean;
    /** Starting images as data: or https URLs; sent only to models that accept them. */
    references?: string[];
  } = {},
): Promise<GeneratedImage> {
  const kind = opts.kind ?? "image";
  const cfg = getFeatureConfig(kind);
  if (!isConfigured(cfg)) throw new ImageError("Image provider is not configured.");
  const params = getImageParams(kind);

  const entry = opts.entityKey ? getLedgerEntry(kind, opts.entityKey) : undefined;
  const anchor = entry?.prompt?.trim() ?? "";

  const baseSubject =
    params.expand && !opts.expanded
      ? await expandPrompt(sceneDescription, params.systemPrompt)
      : sceneDescription.trim();

  // A starting image goes only to an OpenRouter model whose catalog lists `input_references`;
  // the prompt then says to work from it rather than start over.
  const references =
    opts.references?.length &&
    cfg.provider === "openrouter" &&
    (await imageModelTakesReferences(cfg.model))
      ? opts.references
      : [];

  // Compose the subject: a keyed entity's stable appearance anchor leads, then this scene's
  // specifics (if any). Non-keyed generations are just the subject.
  let subject: string;
  if (anchor) subject = baseSubject ? `${anchor}. ${baseSubject}` : anchor;
  else subject = baseSubject;

  // Prepend the global positive/style prefix so all art shares a look (SD "style, subject").
  // Tokens sit on a map: ask a model that can return real alpha for a transparent background. A
  // model that cannot would only paint a checkerboard, so nothing is asked of it.
  const transparency =
    kind === "token" && cfg.provider === "openrouter"
      ? await imageModelTransparency(cfg.model)
      : { transparent: false, formats: [] as string[] };

  const style = params.positive.trim();
  let styled = style ? `${style}, ${subject}` : subject;
  if (transparency.transparent) styled = `${styled}. ${TRANSPARENT_BACKGROUND_NOTE}`;
  const prompt = references.length ? `${STARTING_IMAGE_NOTE} ${styled}` : styled;

  // Resolve the seed: reuse the entity's, else the global fixed seed, else a concrete random
  // seed for keyed entities (so it can be reused), else -1 for a one-off random image.
  let seed: number;
  if (entry) seed = entry.seed;
  else if (params.seed >= 0) seed = params.seed;
  else if (opts.entityKey) seed = Math.floor(Math.random() * 2 ** 31);
  else seed = -1;

  const body: Record<string, unknown> = {
    model: cfg.model,
    prompt,
    n: 1,
    response_format: "b64_json",
    // SD-compatible extras (harmless to OpenAI):
    steps: params.steps,
    cfg_scale: params.cfg,
    sampler_name: params.sampler,
    negative_prompt: params.negative,
  };
  // "" (native) sends nothing, so the model returns its own default. On OpenRouter a "WxH" preset
  // becomes the model's nearest aspect ratio (+ resolution tier): almost no OpenRouter image model
  // takes pixels, and those that do reject pixels combined with a ratio. A custom endpoint gets the
  // pixels verbatim, as SD-style servers expect.
  const size = params.size.trim();
  if (size && cfg.provider === "openrouter") {
    Object.assign(
      body,
      openRouterImageSize(size, await fetchOpenRouterMediaModel("images", cfg.model)),
    );
  } else if (size) {
    body.size = size;
  }
  if (seed >= 0) body.seed = seed;
  if (references.length) {
    body.input_references = references.map((url) => ({ type: "image_url", image_url: { url } }));
  }
  if (transparency.transparent) {
    body.background = "transparent";
    // Alpha needs a format that keeps it; a model listing no formats chooses its own.
    const format = ["png", "webp"].find((f) => transparency.formats.includes(f));
    if (format) body.output_format = format;
  }

  const res = await fetch(`${resolveBaseUrl(cfg)}/images/generations`, {
    method: "POST",
    headers: authHeaders(cfg),
    body: JSON.stringify(body),
    signal: opts.signal,
  });
  if (!res.ok) throw new ImageError(`Image error (${res.status}): ${await res.text()}`);

  const json = await res.json();
  const first = json?.data?.[0];
  // The anchor to persist for a keyed entity: keep the first-captured appearance stable
  // (don't overwrite it with later scene-specific text).
  const newAnchor = opts.entityKey ? anchor || baseSubject : undefined;
  const usedReference = references.length > 0;
  if (first?.b64_json) {
    return {
      src: `data:image/png;base64,${first.b64_json}`,
      prompt,
      seed,
      model: cfg.model,
      anchor: newAnchor,
      usedReference,
      transparent: transparency.transparent,
    };
  }
  if (first?.url) {
    return {
      src: String(first.url),
      prompt,
      seed,
      model: cfg.model,
      anchor: newAnchor,
      usedReference,
      transparent: transparency.transparent,
    };
  }
  throw new ImageError("Image response contained no image data.");
}
