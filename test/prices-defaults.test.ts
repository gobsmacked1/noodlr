import { test } from "node:test";
import assert from "node:assert/strict";

const g = globalThis as any;
const stored: Record<string, unknown> = {};
g.game = {
  user: { id: "gm", isGM: true },
  users: { activeGM: { id: "gm" } },
  settings: {
    get: (m: string, k: string) => stored[`${m}.${k}`] ?? "",
    set: async (m: string, k: string, v: unknown) => {
      stored[`${m}.${k}`] = v;
    },
  },
};

const { formatPricing, videoPrice } = await import("../src/providers/models");
const { retireOldDefaults } = await import("../src/prompts/fields");
const { RETIRED_PROMPT_DEFAULTS, TTS_INSTRUCTIONS_DEFAULT } = await import("../src/prompts");

test("list prices read per million tokens; a listed zero is not called free", () => {
  assert.equal(
    formatPricing("google/gemini-3.1-flash-lite-image", {
      prompt: "0.00000025",
      completion: "0.0000015",
      image_output: "0.00003",
    }),
    "in $0.25 · out $1.50 · image out $30.00 /1M tokens",
  );
  assert.equal(
    formatPricing("microsoft/mai-voice-2", { prompt: "0.000022", completion: "0" }),
    "in $22.00 /1M tokens",
  );
  assert.equal(formatPricing("google/lyria-3-clip-preview", { prompt: "0", completion: "0" }), "");
  assert.equal(formatPricing("meta/llama:free", { prompt: "0", completion: "0" }), "free");
});

test("video rates read per second in every form the catalog uses, else per token", () => {
  assert.equal(
    videoPrice({ pricing_skus: { duration_seconds_without_audio_720p: "0.08" } }),
    "from $0.08/s",
  );
  assert.equal(
    videoPrice({ pricing_skus: { cents_per_second_output_low_720p: "10" } }),
    "from $0.10/s",
  );
  assert.equal(
    videoPrice({ pricing_skus: { cents_per_video_output_second_480p: "5" } }),
    "from $0.05/s",
  );
  assert.equal(
    videoPrice({ pricing_skus: { video_tokens: "0.000007" } }),
    "video $7.00 /1M tokens",
  );
  assert.equal(videoPrice({ pricing_skus: { cents_per_megapixel_second_precise: "3.5" } }), "");
});

test("a world still on the old shipped style moves to the new one; edited text stays", async () => {
  stored["noodlr.tts.instructions"] = RETIRED_PROMPT_DEFAULTS["tts.instructions"][0];
  await retireOldDefaults();
  assert.equal(stored["noodlr.tts.instructions"], TTS_INSTRUCTIONS_DEFAULT);

  stored["noodlr.tts.instructions"] = "Narrate like a pirate.";
  await retireOldDefaults();
  assert.equal(stored["noodlr.tts.instructions"], "Narrate like a pirate.");
});
