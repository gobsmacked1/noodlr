import { test } from "node:test";
import assert from "node:assert/strict";

const g = globalThis as any;
g.game = {
  settings: {
    get: (_m: string, k: string) =>
      k === "tts.creatureVoices"
        ? JSON.stringify({ "humanoid (goblinoid)": { voice: "Gruff" } })
        : "",
  },
};

const { voiceFor } = await import("../src/media/creature-voice");

const goblin = { system: { details: { type: { value: "humanoid", subtype: "goblinoid" } } } };
const commoner = { system: { details: { type: { value: "humanoid", subtype: "human" } } } };

test("the goblin boss speaks in his own voice, with no narration style", () => {
  assert.deepEqual(voiceFor(goblin, { model: "elevenlabs/eleven-v4", voice: "Boss" }), {
    voice: "Boss",
    model: "elevenlabs/eleven-v4",
    instructions: "",
  });
});

test("the rest of the horde speaks in the goblin creature-type voice, with no style", () => {
  assert.deepEqual(voiceFor(goblin, null), { voice: "Gruff", instructions: "" });
});

test("a character with no voice defined anywhere falls back to Polly: her voice and her style", () => {
  assert.deepEqual(voiceFor(commoner, null), {});
  assert.deepEqual(voiceFor(null, null), {});
});
