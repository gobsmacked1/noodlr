import { test } from "node:test";
import assert from "node:assert/strict";

const { Cooldowns, HourlyCap, describeEvents, eventKey } = await import("../src/host/events");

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
