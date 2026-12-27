import test from "node:test";
import assert from "node:assert/strict";
import { getReconnectDelay, isSocketMessageStale } from "../src/lib/engine/reconnect";

test("reconnect delay grows exponentially and respects the ceiling", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(n => getReconnectDelay(n)),
    [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]);
});

test("reconnect delay handles invalid and negative attempts safely", () => {
  assert.equal(getReconnectDelay(-4), 1_000);
  assert.equal(getReconnectDelay(Number.NaN), 1_000);
  assert.equal(getReconnectDelay(2, 500, 2_000), 2_000);
});

test("socket freshness detects stale and invalid heartbeat timestamps", () => {
  assert.equal(isSocketMessageStale(10_000, 84_999), false);
  assert.equal(isSocketMessageStale(10_000, 85_001), true);
  assert.equal(isSocketMessageStale(Number.NaN, 20_000), true);
  assert.equal(isSocketMessageStale(10_000, 20_000, 0), true);
});
