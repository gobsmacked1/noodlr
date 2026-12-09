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

const { inCharacterLine, narrationLine, narrationIntent } = await import("../src/media/ic-voice");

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

test("a line in a language Polyglot hides from some players is never read aloud", () => {
  g.game = { settings: { get: () => "common" } };
  assert.notEqual(inCharacterLine(msg({ flags: { polyglot: { language: "common" } } })), null);
  assert.equal(inCharacterLine(msg({ flags: { polyglot: { language: "infernal" } } })), null);
  g.game = {
    settings: {
      get: () => {
        throw new Error("not registered");
      },
    },
  };
  assert.equal(inCharacterLine(msg({ flags: { polyglot: { language: "elvish" } } })), null);
  assert.notEqual(inCharacterLine(msg()), null, "no Polyglot tag: spoken");
});

test("a long speech is cut at a sentence end", () => {
  const long = `${"The ridge is held by goblins. ".repeat(20)}Retreat now!`;
  const line = inCharacterLine(msg({ content: long }));
  assert.ok((line?.text.length ?? 0) <= 400);
  assert.ok(line?.text.endsWith("."));
});

const gmLine = (over: Record<string, unknown> = {}) => ({
  style: 0,
  author: { isGM: true },
  whisper: [],
  blind: false,
  rolls: [],
  flags: {},
  speaker: { alias: "Gamemaster" },
  content: "<p>The torches gutter as a cold wind sweeps through the hall.</p>",
  ...over,
});

test("a GM's untagged public line is narration", () => {
  assert.equal(
    narrationLine(gmLine()),
    "The torches gutter as a cold wind sweeps through the hall.",
  );
  assert.equal(
    narrationLine(gmLine({ flags: { polyglot: { language: "common" } } })) !== null,
    true,
    "Polyglot tags typed chat; that is still narration",
  );
});

test("players, /ooc, emotes, whispers, rolls, speakers, cards and noodlr's own lines are not narration", () => {
  assert.equal(narrationLine(gmLine({ author: { isGM: false } })), null, "a player");
  assert.equal(narrationLine(gmLine({ style: 1, flags: { noodlr: { ooc: true } } })), null, "/ooc");
  assert.equal(narrationLine(gmLine({ style: 3 })), null, "emote");
  assert.equal(narrationLine(gmLine({ style: 2, speaker: { actor: "h1" } })), null, "in character");
  assert.equal(narrationLine(gmLine({ speaker: { actor: "h1" } })), null, "has a speaker");
  assert.equal(narrationLine(gmLine({ whisper: ["p1"] })), null, "whisper");
  assert.equal(narrationLine(gmLine({ rolls: [{}] })), null, "roll");
  assert.equal(
    narrationLine(gmLine({ flags: { noodlr: { dmNarration: true } } })),
    null,
    "Polly's mirror",
  );
  assert.equal(narrationLine(gmLine({ type: "usage" })), null, "a system's card type");
  assert.equal(
    narrationLine(
      gmLine({ content: '<div class="dnd5e2 chat-card"><header>Fireball</header></div>' }),
    ),
    null,
    "card markup",
  );
});

test("Foundry 14 stores a GM's plain typed line as out-of-character: that is still narration", () => {
  assert.equal(
    narrationLine(gmLine({ style: 1 })),
    "The torches gutter as a cold wind sweeps through the hall.",
  );
});

test("the line is classified as it is typed: /ooc stays talk, In Character with no token narrates", () => {
  assert.equal(narrationIntent("<p>/ooc back in five</p>", "public", false), "ooc");
  assert.equal(narrationIntent("<p>The gate creaks open.</p>", "ic", false), "narrate");
  assert.equal(
    narrationIntent("<p>The gate creaks open.</p>", "ic", true),
    "pass",
    "token selected: in character",
  );
  assert.equal(
    narrationIntent("<p>The gate creaks open.</p>", "public", false),
    "pass",
    "stored as OOC, narrated on create",
  );
  assert.equal(narrationIntent("<p>/r 1d20</p>", "ic", false), "pass", "commands are Foundry's");
  assert.equal(narrationIntent("", "ic", false), "pass");
});
