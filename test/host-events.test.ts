import { test } from "node:test";
import assert from "node:assert/strict";

const { Cooldowns, HourlyCap, chatLineOf, describeEvents, eventKey } =
  await import("../src/host/events");

const STYLES = { OTHER: 0, OOC: 1, IC: 2, EMOTE: 3 };
const player = { id: "u1", name: "Bianca", isGM: false };

test("table chat: players' lines and rolls count; GMs, whispers, cards and foreign tongues do not", () => {
  const line = (m: object, common = true) => chatLineOf({ author: player, ...m }, STYLES, common);
  assert.deepEqual(line({ style: STYLES.IC, content: "<p>Who goes there?</p>" }), {
    style: "in character",
    text: "Who goes there?",
  });
  assert.equal(
    line({ style: STYLES.OOC, content: "Polly, can I see the altar?" })?.style,
    "out of character",
  );
  assert.deepEqual(
    line({ isRoll: true, flavor: "Perception Check", rolls: [{ total: 17 }], whisper: ["gm"] }),
    {
      style: "roll",
      text: "Perception Check: 17",
    },
  );
  assert.equal(
    line({
      isRoll: true,
      flavor: "Constitution Saving Throw",
      rolls: [{ total: 4 }],
      flags: { dnd5e: { roll: { type: "save" } } },
    }),
    null,
    "a saving throw a trap asked for",
  );
  assert.equal(
    line({
      isRoll: true,
      flavor: "Stealth",
      rolls: [{ total: 12 }],
      flags: { dnd5e: { roll: { type: "skill" } } },
    })?.style,
    "roll",
  );
  const typed = (type: string, flavor: string) =>
    line({ isRoll: true, type, flavor, rolls: [{ total: 9 }] });
  assert.equal(typed("save", "Dexterity Saving Throw"), null, "dnd5e 6: a save by message type");
  assert.equal(typed("attack", "Scimitar"), null, "dnd5e 6: an attack");
  assert.equal(typed("damage", "Scimitar"), null, "dnd5e 6: damage");
  assert.equal(typed("check", "Dexterity (Stealth) Check")?.style, "roll", "dnd5e 6: a check");
  assert.equal(typed("base", "1d20")?.style, "roll", "a plain dice roll");
  assert.equal(line({ style: STYLES.IC, content: "psst", whisper: ["u2"] }), null, "a whisper");
  assert.equal(line({ style: STYLES.OTHER, content: "<div>an item card</div>" }), null, "a card");
  assert.equal(
    line({ style: STYLES.IC, content: "Elvish words" }, false),
    null,
    "a foreign tongue",
  );
  assert.equal(
    line({ style: STYLES.IC, content: "x", flags: { noodlr: { say: true } } }),
    null,
    "our own",
  );
  assert.equal(
    chatLineOf({ author: { ...player, isGM: true }, style: STYLES.IC, content: "x" }, STYLES, true),
    null,
    "a Gamemaster",
  );
});

test("each chat line is its own event, read as who said what", () => {
  const e = (id: string, text: string) => ({
    kind: "chat" as const,
    userId: "u1",
    userName: "Bianca",
    messageId: id,
    speaker: "Lily Nightshade",
    style: "in character" as const,
    text,
  });
  assert.equal(
    describeEvents([e("m1", "Hello?"), e("m2", "Anyone?")]),
    '- Lily Nightshade (Bianca), in character: "Hello?"\n- Lily Nightshade (Bianca), in character: "Anyone?"',
  );
});

test("the hourly cap allows max calls in any rolling hour", () => {
  let now = 0;
  const cap = new HourlyCap(
    () => 3,
    () => now,
  );
  assert.deepEqual([cap.take(), cap.take(), cap.take(), cap.take()], [true, true, true, false]);
  now = 59 * 60_000;
  assert.equal(cap.take(), false, "still within the hour");
  now = 60 * 60_000 + 1;
  assert.equal(cap.take(), true, "the first calls have aged out");
  assert.equal(cap.used, 1);
});

test("a cooldown lets the same thing through once, then again after it passes", () => {
  let now = 0;
  const cd = new Cooldowns(() => now);
  assert.equal(cd.ready("door:w1", 1000), true);
  assert.equal(cd.ready("door:w1", 1000), false);
  assert.equal(cd.ready("door:w2", 1000), true, "another door is another thing");
  now = 1000;
  assert.equal(cd.ready("door:w1", 1000), true);
});

test("a batch describes each thing once, keeping the latest", () => {
  const text = describeEvents([
    { kind: "arrival", userId: "u1", userName: "Bianca", characters: ["Lily Nightshade"] },
    {
      kind: "door",
      userId: "u2",
      userName: "Pinka",
      token: "Huntress",
      wallId: "w1",
      sceneName: "Keep",
    },
    {
      kind: "arrival",
      userId: "u1",
      userName: "Bianca",
      characters: ["Lily Nightshade", "Huntress"],
    },
  ]);
  assert.equal(
    text,
    "- Bianca has joined the game, playing Lily Nightshade and Huntress.\n" +
      "- Huntress (Pinka) opened a door on Keep.",
  );
});

test("a region event carries the Gamemaster's note, labelled as private prep", () => {
  const e = {
    kind: "region" as const,
    userId: "u1",
    userName: "Bianca",
    token: "Lily Nightshade",
    regionId: "r1",
    regionName: "The Shrine",
    sceneName: "Keep",
    note: "Old incense. The idol's eyes are rubies.",
  };
  assert.equal(eventKey(e), "region:r1:Lily Nightshade");
  assert.match(
    describeEvents([e]),
    /entered "The Shrine" on Keep\.\nThe Gamemaster's note .*private prep/,
  );
});
