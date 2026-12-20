import { test } from "node:test";
import assert from "node:assert/strict";

const { hostDecision, shouldAnnounce, spectatorNames, watchesOnly } =
  await import("../src/host/bot");

test("a named spectator ranked below the bot only watches; one who outranks it takes the table", () => {
  const names = spectatorNames(" Spectator , Watcher,, ");
  assert.deepEqual([...names], ["spectator", "watcher"]);
  const bot = { role: 3, id: "m" };
  assert.equal(watchesOnly({ name: "Spectator", role: 3, id: "z" }, bot, names), true);
  assert.equal(watchesOnly({ name: "spectator", role: 2, id: "a" }, bot, names), true);
  assert.equal(watchesOnly({ name: "Spectator", role: 3, id: "a" }, bot, names), false);
  assert.equal(watchesOnly({ name: "Spectator", role: 4, id: "z" }, bot, names), false);
  assert.equal(watchesOnly({ name: "GM", role: 3, id: "z" }, bot, names), false);
});

const table = (over: Record<string, unknown> = {}) => ({
  otherGmOnline: false,
  playersOnline: 0,
  paused: true,
  unpause: true,
  repause: true,
  ...over,
});

test("a human GM online: the bot is not in charge and leaves the pause alone", () => {
  assert.deepEqual(hostDecision(table({ otherGmOnline: true, playersOnline: 2 })), {
    inCharge: false,
    pause: null,
  });
  assert.deepEqual(hostDecision(table({ otherGmOnline: true, paused: false })), {
    inCharge: false,
    pause: null,
  });
});

test("in charge: a player arriving at a paused world unpauses it", () => {
  assert.deepEqual(hostDecision(table({ playersOnline: 1 })), { inCharge: true, pause: false });
  assert.deepEqual(hostDecision(table({ playersOnline: 1, paused: false })), {
    inCharge: true,
    pause: null,
  });
  assert.equal(hostDecision(table({ playersOnline: 1, unpause: false })).pause, null, "toggle off");
});

test("in charge: the last player leaving pauses the world again", () => {
  assert.deepEqual(hostDecision(table({ paused: false })), { inCharge: true, pause: true });
  assert.equal(hostDecision(table({ paused: true })).pause, null, "already paused");
  assert.equal(hostDecision(table({ paused: false, repause: false })).pause, null, "toggle off");
});

test("announcements say each change once and survive the bot reconnecting", () => {
  assert.equal(shouldAnnounce("in-charge", null), true, "first take-over");
  assert.equal(shouldAnnounce("in-charge", "in-charge"), false, "reconnect while in charge");
  assert.equal(shouldAnnounce("in-charge", "handed-back"), true, "GM left again");
  assert.equal(shouldAnnounce("handed-back", "in-charge"), true, "GM came back");
  assert.equal(shouldAnnounce("handed-back", "handed-back"), false);
  assert.equal(shouldAnnounce("handed-back", null), false, "nothing to hand back");
});
