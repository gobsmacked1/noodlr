import { test } from "node:test";
import assert from "node:assert/strict";
import { fitVideoRequest, nearestAspect, openRouterImageSize } from "../src/media/dimensions";
import { pcm16ToWav } from "../src/media/music";
import { hashText, isStored, legacyHashText } from "../src/rag/local/store";
import { errorText } from "../src/constants";
import { sceneTitle } from "../src/tipster/scene";
import { resolvePlace, resolveToken } from "../src/verbs/resolver";

// The default image model on 2026-12-07 (OpenRouter /images/models).
const geminiLite = {
  supported_parameters: {
    resolution: { type: "enum", values: ["1K"] },
    aspect_ratio: {
      type: "enum",
      values: [
        "1:1",
        "1:4",
        "1:8",
        "2:3",
        "3:2",
        "3:4",
        "4:1",
        "4:3",
        "4:5",
        "5:4",
        "8:1",
        "9:16",
        "16:9",
        "21:9",
      ],
    },
  },
};
// The default video model.
const veoFast = {
  supported_durations: [4, 6, 8],
  supported_aspect_ratios: ["16:9", "9:16"],
  supported_resolutions: ["720p", "1080p", "4K"],
};

test("image presets become the model's aspect ratio and tier, never pixels it would refuse", () => {
  assert.deepEqual(openRouterImageSize("1536x640", geminiLite), {
    aspect_ratio: "21:9",
    resolution: "1K",
  });
  assert.deepEqual(openRouterImageSize("896x1192", geminiLite), {
    aspect_ratio: "3:4",
    resolution: "1K",
  });
  assert.deepEqual(openRouterImageSize("1024x1024", geminiLite), {
    aspect_ratio: "1:1",
    resolution: "1K",
  });
  // Catalog unreachable: OpenRouter's standard ratios, no tier.
  assert.deepEqual(openRouterImageSize("1536x640", null), { aspect_ratio: "21:9" });
  // A model that takes only pixels gets pixels.
  assert.deepEqual(openRouterImageSize("512x512", { supported_parameters: { size: {} } }), {
    size: "512x512",
  });
  assert.equal(nearestAspect(2, 1, ["16:9", "9:16"]), "16:9");
});

test("video requests snap to what the model lists, and say what changed", () => {
  const fit = fitVideoRequest({ duration: 12, aspect: "4:3", resolution: "720p" }, veoFast);
  assert.equal(fit.duration, 8);
  assert.equal(fit.aspect, "16:9");
  assert.equal(fit.resolution, "720p");
  assert.equal(fit.adjusted.length, 2);
  const ok = fitVideoRequest({ duration: 6, aspect: "16:9", resolution: "1080p" }, veoFast);
  assert.deepEqual(ok.adjusted, []);
  assert.equal(
    fitVideoRequest({ duration: 12, aspect: "4:3", resolution: "x" }, null).duration,
    12,
  );
});

test("PCM16 music is wrapped in a WAV header a browser can play", () => {
  const wav = pcm16ToWav(new Uint8Array(48000), 24000);
  const v = new DataView(wav.buffer);
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), "RIFF");
  assert.equal(String.fromCharCode(...wav.slice(8, 12)), "WAVE");
  assert.equal(v.getUint32(24, true), 24000);
  assert.equal(v.getUint32(40, true), 48000);
  assert.equal(wav.length, 48044);
});

test("RAG Lite hashes are 64-bit and still recognise text stored under the old hash", () => {
  const text = "The bell tower of Saltmarsh has been silent for a hundred years.";
  assert.equal(hashText(text).length, 16);
  assert.ok(isStored(new Set([legacyHashText(text)]), text), "old row: not stored twice");
  assert.ok(!isStored(new Set([legacyHashText("something else")]), text));
  const seen = new Set<string>();
  for (let i = 0; i < 20000; i++) seen.add(hashText(`chunk ${i} of the Monster Manual`));
  assert.equal(seen.size, 20000);
});

test("an error in a log line is its message and stack, not a class name", () => {
  const t = errorText(new TypeError("tokenizer is not a function"));
  assert.match(t, /^TypeError: tokenizer is not a function/);
  assert.equal(errorText("plain"), "plain");
});

function playerScene() {
  const coll = <T extends { id: string }>(xs: T[]) =>
    Object.assign([...xs], { get: (id: string) => xs.find((x) => x.id === id) });
  const point = (x: number, y: number) => () => ({ x, y });
  const tokens = [
    {
      id: "a1",
      name: "Mira",
      hidden: false,
      displayName: 0,
      actor: { name: "Mira", testUserPermission: () => true },
      getCenterPoint: point(100, 100),
    },
    {
      id: "a2",
      name: "Doppelganger",
      hidden: false,
      displayName: 0,
      actor: { name: "Doppelganger", testUserPermission: () => false },
      getCenterPoint: point(300, 100),
    },
    {
      id: "a3",
      name: "Innkeeper",
      hidden: false,
      displayName: 50,
      actor: { name: "Innkeeper", testUserPermission: () => false },
      getCenterPoint: point(500, 100),
    },
  ];
  const region = (name: string, visibility: number) => ({
    name,
    visibility,
    bounds: { x: 0, y: 0, width: 100, height: 100 },
    polygonTree: { testPoint: () => true },
  });
  const gmNote = {
    text: "Trap trigger",
    x: 10,
    y: 10,
    author: { isGM: true },
    _source: { author: "gm" },
  };
  return {
    name: "Ambush — DO NOT SHOW",
    navName: "",
    navigation: false,
    grid: { size: 100 },
    tokens: coll(tokens),
    regions: [region("Market Square", 2), region("Hidden Vault", 0)],
    notes: [gmNote],
    drawings: [],
  };
}

test("players never learn a GM's scene title, GM-only regions, GM notes or hidden nameplates", () => {
  const g = globalThis as any;
  g.game ??= { journal: [] };
  g.CONST = {
    ...(g.CONST ?? {}),
    REGION_VISIBILITY: { ALWAYS: 2 },
    TOKEN_DISPLAY_MODES: { HOVER: 30, ALWAYS: 50 },
  };
  const scene = playerScene();
  const player = { id: "p1" };
  assert.equal(sceneTitle(scene, false), "");
  assert.equal(sceneTitle(scene, true), "Ambush — DO NOT SHOW");
  assert.equal(sceneTitle({ ...scene, navigation: true }, false), "Ambush — DO NOT SHOW");
  assert.equal(sceneTitle({ ...scene, navName: "The Crossroads" }, false), "The Crossroads");

  assert.equal(resolvePlace("Market Square", scene, player).label, "Market Square");
  assert.throws(() => resolvePlace("Hidden Vault", scene, player), /No place/);
  assert.equal(resolvePlace("Hidden Vault", scene).label, "Hidden Vault");
  assert.throws(() => resolvePlace("Trap trigger", scene, player), /No place/);
  assert.equal(resolvePlace("Innkeeper", scene, player).label, "Innkeeper");
  assert.throws(() => resolvePlace("Doppelganger", scene, player), /No place/);
  assert.equal(resolveToken("Mira", scene, { visibleTo: player }).id, "a1");
  assert.throws(() => resolveToken("Doppelganger", scene, { visibleTo: player }), /No token/);
});
