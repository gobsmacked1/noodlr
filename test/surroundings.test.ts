import { test } from "node:test";
import assert from "node:assert/strict";

const { doorWords, relative } = await import("../src/tipster/surroundings");

test("positions read as squares, feet and a compass direction", () => {
  assert.equal(
    relative({ x: 0, y: 0 }, { x: 0, y: -800 }, 100, 5, "ft"),
    "8 squares (40 ft) north",
  );
  assert.equal(
    relative({ x: 0, y: 0 }, { x: -300, y: 300 }, 100, 5, "ft"),
    "4.2 squares (21 ft) south-west",
  );
  assert.equal(relative({ x: 0, y: 0 }, { x: 100, y: 0 }, 100, 5, "ft"), "1 square (5 ft) east");
  assert.equal(relative({ x: 0, y: 0 }, { x: 20, y: 10 }, 100, 5, "ft"), "right here");
});

test("a player never learns a door is locked or that a secret door exists; the GM sees both", () => {
  const mid = { x: 0, y: 0 };
  assert.equal(doorWords({ door: 1, ds: 2, mid }, false), "a closed door");
  assert.equal(doorWords({ door: 1, ds: 1, mid }, false), "an open door");
  assert.equal(doorWords({ door: 2, ds: 0, mid }, false), null);
  assert.equal(doorWords({ door: 1, ds: 2, mid }, true), "a locked door");
  assert.equal(doorWords({ door: 2, ds: 2, mid }, true), "a locked secret door");
});
