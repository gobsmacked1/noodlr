import { test } from "node:test";
import assert from "node:assert/strict";
import { SpeechBudget } from "../src/media/speech-budget";

test("the same line is not spoken twice within five minutes", () => {
  const b = new SpeechBudget(() => 100);
  assert.equal(b.take("Stay alert!", 0), null);
  assert.equal(b.take("  stay   ALERT! ", 60_000), "repeat");
  assert.equal(b.take("Stay alert!", 5 * 60_000 + 1), null);
});

test("no more than the hourly limit, in a rolling hour", () => {
  const b = new SpeechBudget(() => 3);
  assert.equal(b.take("one", 0), null);
  assert.equal(b.take("two", 1000), null);
  assert.equal(b.take("three", 2000), null);
  assert.equal(b.take("four", 3000), "limit");
  assert.equal(b.used(3000), 3);
  assert.equal(b.take("four", 3_600_001), null, "the first line has rolled out of the hour");
  assert.equal(new SpeechBudget(() => 0).take("anything", 0), "limit", "0 turns speech off");
});
