// Music (text-to-audio) generation. OpenRouter has no dedicated music endpoint: music models
// (e.g. google/lyria-3-*) run through /chat/completions with `modalities:["text","audio"]` and
// `stream:true`, delivering base64 audio incrementally in `delta.audio.data`. We concatenate all
// base64 chunks and decode once (chunk boundaries aren't 4-char aligned, so per-chunk decode
// would corrupt the file). Verified against OpenRouter's audio-output docs.

import { getFeatureConfig } from "../providers/config";
import { isConfigured, resolveBaseUrl } from "../providers/types";

export class MusicError extends Error {}

export interface GeneratedMusic {
  blob: Blob;
  format: string;
  transcript?: string;
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return "";
  }
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function mimeFor(format: string): string {
  switch (format) {
    case "wav":
      return "audio/wav";
    case "opus":
    case "ogg":
      return "audio/ogg";
    case "flac":
      return "audio/flac";
    default:
      return "audio/mpeg";
  }
}

/**
 * Streamed audio output: OpenRouter's audio guide uses `pcm16` for streamed chat audio, and OpenAI's
 * audio models accept nothing else there; Lyria returns MP3 (verified 2026-07). PCM16 here is
 * OpenAI's layout — 24 kHz, mono, 16-bit little-endian — and has no header of its own.
 */
const PCM16_RATE = 24_000;

function initialFormat(model: string): string {
  return /^openai\//i.test(model.trim()) ? "pcm16" : "mp3";
}

/** A provider refusing the requested audio format, as opposed to any other failure. */
function isFormatRefusal(status: number, body: string): boolean {
  return (status === 400 || status === 422) && /format|pcm16|mp3|stream/i.test(body);
}

/** Raw PCM16 mono -> a playable WAV file (44-byte RIFF header). */
export function pcm16ToWav(pcm: Uint8Array, sampleRate = PCM16_RATE): Uint8Array {
  const out = new Uint8Array(44 + pcm.length);
  const v = new DataView(out.buffer);
  const ascii = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i);
  };
  ascii(0, "RIFF");
  v.setUint32(4, 36 + pcm.length, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  v.setUint32(16, 16, true); // fmt chunk size
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true); // byte rate
  v.setUint16(32, 2, true); // block align
  v.setUint16(34, 16, true); // bits per sample
  ascii(36, "data");
  v.setUint32(40, pcm.length, true);
  out.set(pcm, 44);
  return out;
}

/** Generate music from a text prompt. Returns an audio Blob. Throws MusicError on failure. */
export async function generateMusic(
  prompt: string,
  opts: { signal?: AbortSignal; format?: string } = {},
): Promise<GeneratedMusic> {
  const cfg = getFeatureConfig("music");
  if (!isConfigured(cfg)) throw new MusicError("Music provider is not configured.");
  let format = opts.format ?? initialFormat(cfg.model);

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (cfg.apiKey.trim()) headers["Authorization"] = `Bearer ${cfg.apiKey.trim()}`;

  const request = (fmt: string) =>
    fetch(`${resolveBaseUrl(cfg)}/chat/completions`, {
      method: "POST",
      headers,
      signal: opts.signal,
      body: JSON.stringify({
        model: cfg.model,
        messages: [{ role: "user", content: prompt }],
        modalities: ["text", "audio"],
        audio: { format: fmt },
        stream: true,
      }),
    });

  let res = await request(format);
  if (!res.ok && format !== "pcm16") {
    const body = await safeText(res);
    if (!isFormatRefusal(res.status, body)) {
      throw new MusicError(`Music error (${res.status}): ${body}`);
    }
    format = "pcm16";
    res = await request(format);
  }
  if (!res.ok || !res.body) {
    throw new MusicError(`Music error (${res.status}): ${await safeText(res)}`);
  }

  const b64parts: string[] = [];
  let transcript = "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    buffer = buffer.replace(/\r\n/g, "\n");
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      for (const line of frame.split("\n")) {
        const t = line.trim();
        if (!t.startsWith("data:")) continue;
        const data = t.slice(5).trim();
        if (data === "[DONE]") continue;
        try {
          const json = JSON.parse(data);
          const audio = json?.choices?.[0]?.delta?.audio;
          if (audio?.data) b64parts.push(String(audio.data));
          if (audio?.transcript) transcript += String(audio.transcript);
        } catch {
          /* keepalive / partial frame — ignore */
        }
      }
    }
  }

  if (b64parts.length === 0) throw new MusicError("Music response contained no audio data.");
  const bytes = base64ToBytes(b64parts.join(""));
  if (format === "pcm16") {
    const wav = pcm16ToWav(bytes);
    return {
      blob: new Blob([wav.buffer as ArrayBuffer], { type: "audio/wav" }),
      format: "wav",
      transcript: transcript || undefined,
    };
  }
  return {
    blob: new Blob([bytes.buffer as ArrayBuffer], { type: mimeFor(format) }),
    format,
    transcript: transcript || undefined,
  };
}
