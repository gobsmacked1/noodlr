import { test } from "node:test";
import assert from "node:assert/strict";

const g = globalThis as any;
const settings: Record<string, unknown> = {
  "noodlr.openrouterApiKey": "k",
  "noodlr.tts.provider": "openrouter",
  "noodlr.tts.model": "elevenlabs/eleven-v4",
  "noodlr.tts.instructions": "",
  "noodlr.tts.pitchSupported": false,
};
g.game = { settings: { get: (m: string, k: string) => settings[`${m}.${k}`] ?? "" } };

const speech = (id: string, formats: string[]) => ({
  id,
  output_modalities: [
    { type: "speech", supported_parameters: { voice: {}, response_format: { values: formats } } },
  ],
});
const bodies: any[] = [];
g.fetch = async (url: string, init?: any) => {
  if (url.endsWith("/audio/speech/models")) {
    return new Response(
      JSON.stringify({
        data: [
          speech("elevenlabs/eleven-v4", ["mp3", "pcm"]),
          speech("google/gemini-3.8-flash-tts", ["pcm", "wav"]),
          speech("heygen/heygen-voice-1", ["pcm"]),
        ],
      }),
    );
  }
  bodies.push(JSON.parse(init.body));
  return new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "audio/mpeg" } });
};

const { synthesizeSpeech, TtsError } = await import("../src/media/tts");
const { fetchOpenRouterSpeechModelIds } = await import("../src/providers/models");

test("speech asks each model for a format browsers play: mp3, else wav", async () => {
  await synthesizeSpeech("Hello", { voice: "Rachel" });
  assert.equal(bodies.at(-1).response_format, "mp3");
  await synthesizeSpeech("Hello", { voice: "Kore", model: "google/gemini-3.8-flash-tts" });
  assert.equal(bodies.at(-1).response_format, "wav", "Gemini TTS rejects mp3");
});

test("a model that returns only raw PCM is refused with a reason, before any paid request", async () => {
  const before = bodies.length;
  await assert.rejects(
    () => synthesizeSpeech("Hello", { voice: "x", model: "heygen/heygen-voice-1" }),
    (err: unknown) => err instanceof TtsError && /raw audio/.test(String((err as Error).message)),
  );
  assert.equal(bodies.length, before);
});

test("model lists offer only speech models that can return mp3 or wav", async () => {
  const ids = await fetchOpenRouterSpeechModelIds();
  assert.ok(ids.includes("elevenlabs/eleven-v4"));
  assert.ok(ids.includes("google/gemini-3.8-flash-tts"));
  assert.ok(!ids.includes("heygen/heygen-voice-1"));
});

test("the settings window's Test can use an unsaved provider config", async () => {
  await synthesizeSpeech("Hello", {
    voice: "Kore",
    config: {
      provider: "openrouter",
      model: "google/gemini-3.8-flash-tts",
      baseUrl: "",
      apiKey: "k",
    },
  });
  assert.equal(bodies.at(-1).model, "google/gemini-3.8-flash-tts");
  assert.equal(bodies.at(-1).response_format, "wav");
});
