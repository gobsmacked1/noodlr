import { test } from "node:test";
import assert from "node:assert/strict";

const g = globalThis as any;
g.CONST = { CHAT_MESSAGE_STYLES: { OTHER: 0, OOC: 1, IC: 2, EMOTE: 3 } };
const huntress = { name: "Huntress Wizard" };
g.ChatMessage = { getSpeakerActor: (s: any) => (s?.actor === "h1" ? huntress : null) };
g.DOMParser = class {
  parseFromString(html: string) {
    return { querySelectorAll: () => [], body: { textContent: html.replace(/<[^>]+>/g, " ") } };
  }
};

const { inCharacterLine } = await import("../src/media/ic-voice");

const msg = (over: Record<string, unknown> = {}) => ({
  style: 2,
  whisper: [],
  blind: false,
  rolls: [],
  flags: {},
  speaker: { actor: "h1" },
  content: "<p>Stay behind me.</p>",
  ...over,
});

test("a public in-character line is spoken by its speaker", () => {
  const line = inCharacterLine(msg());
  assert.equal(line?.actor, huntress);
  assert.equal(line?.text, "Stay behind me.");
});

test("emotes, out-of-character, whispers, blind, rolls and noodlr's own cards are not", () => {
  assert.equal(inCharacterLine(msg({ style: 3 })), null, "emote");
  assert.equal(inCharacterLine(msg({ style: 1 })), null, "ooc");
  assert.equal(inCharacterLine(msg({ whisper: ["gm"] })), null, "whisper");
  assert.equal(inCharacterLine(msg({ blind: true })), null, "blind");
  assert.equal(inCharacterLine(msg({ rolls: [{}] })), null, "roll");
  assert.equal(inCharacterLine(msg({ flags: { noodlr: { verb: "say" } } })), null, "say card");
  assert.equal(inCharacterLine(msg({ speaker: { alias: "Narrator" } })), null, "no actor");
});

test("a long speech is cut at a sentence end", () => {
  const long = `${"The ridge is held by goblins. ".repeat(20)}Retreat now!`;
  const line = inCharacterLine(msg({ content: long }));
  assert.ok((line?.text.length ?? 0) <= 400);
  assert.ok(line?.text.endsWith("."));
});
