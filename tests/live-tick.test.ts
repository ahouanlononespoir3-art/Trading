import test from "node:test";
import assert from "node:assert/strict";
import { mergeLiveTickIntoCandles, normalizeDerivTick } from "../src/lib/engine/live-tick";
import type { MarketCandle } from "../src/lib/engine/types";

const tick = (epoch: number, quote: number, symbol = "R_100") => ({ symbol, epoch, quote });
const candle = (epoch: number, open = 100, high = 101, low = 99, close = 100): MarketCandle =>
  ({ epoch, open, high, low, close });

test("normalizes valid Deriv ticks and rejects malformed payloads", () => {
  assert.deepEqual(normalizeDerivTick(tick(1_700_000_000, 100), 1_700_000_000), {
    symbol: "R_100", epoch: 1_700_000_000, quote: 100,
  });
  assert.equal(normalizeDerivTick(tick(1_700_000_000, 100, "  R_100  "), 1_700_000_000)?.symbol, "R_100");
  for (const value of [
    null,
    {},
    tick(1_700_000_000, Number.NaN),
    tick(1_700_000_000, 0),
    tick(1_700_000_000, 100, " "),
    tick(1_700_000_003, 100),
    { symbol: "R_100", quote: 100, epoch: 1.5 },
  ]) {
    assert.equal(normalizeDerivTick(value, 1_700_000_000), null);
  }
});

test("updates the current candle without changing its opening price", () => {
  const initial = [candle(1_700_000_040, 100, 102, 98, 101)];
  const result = mergeLiveTickIntoCandles(initial, {
    symbol: "R_100", epoch: 1_700_000_070, quote: 105,
  }, 60);
  assert.deepEqual(result[0], candle(1_700_000_040, 100, 105, 98, 105));
  assert.deepEqual(initial[0], candle(1_700_000_040, 100, 102, 98, 101));
});

test("starts a new candle when the timeframe bucket advances", () => {
  const initial = [candle(1_700_000_040)];
  const result = mergeLiveTickIntoCandles(initial, {
    symbol: "R_100", epoch: 1_700_000_100, quote: 103,
  }, 60);
  assert.equal(result.length, 2);
  assert.deepEqual(result[1], candle(1_700_000_100, 103, 103, 103, 103));
});

test("ignores delayed ticks from an older candle bucket", () => {
  const initial = [candle(1_700_000_100, 100, 104, 99, 103)];
  const result = mergeLiveTickIntoCandles(initial, {
    symbol: "R_100", epoch: 1_700_000_070, quote: 95,
  }, 60);
  assert.equal(result, initial);
});

test("keeps only the configured number of candles", () => {
  const initial = [candle(60), candle(120)];
  const result = mergeLiveTickIntoCandles(initial, {
    symbol: "R_100", epoch: 180, quote: 103,
  }, 60, 2);
  assert.deepEqual(result.map(item => item.epoch), [120, 180]);
});

test("returns the original series for invalid timeframe or tick data", () => {
  const initial = [candle(60)];
  assert.equal(mergeLiveTickIntoCandles(initial, { symbol: "R_100", epoch: 120, quote: 101 }, 0), initial);
  assert.equal(mergeLiveTickIntoCandles(initial, { symbol: "R_100", epoch: 120, quote: Number.NaN }, 60), initial);
});

test("ignores an older tick even when it belongs to the current candle bucket", () => {
  const initial = [candle(1_700_000_040, 100, 105, 98, 104)];
  const result = mergeLiveTickIntoCandles(initial, {
    symbol: "R_100", epoch: 1_700_000_075, quote: 97,
  }, 60, 5_000, 1_700_000_080);
  assert.equal(result, initial);
});

test("accepts a newer tick in the same candle bucket", () => {
  const initial = [candle(1_700_000_040, 100, 102, 98, 101)];
  const result = mergeLiveTickIntoCandles(initial, {
    symbol: "R_100", epoch: 1_700_000_081, quote: 103,
  }, 60, 5_000, 1_700_000_080);
  assert.deepEqual(result[0], candle(1_700_000_040, 100, 103, 98, 103));
});


test("refuses to merge a tick into a malformed final candle", () => {
  const malformed = [candle(1_700_000_040, 100, 98, 99, 101)];
  const result = mergeLiveTickIntoCandles(malformed, {
    symbol: "R_100", epoch: 1_700_000_081, quote: 103,
  }, 60);
  assert.equal(result, malformed);
});

test("rejects a tick without a valid symbol", () => {
  const initial = [candle(1_700_000_040)];
  const result = mergeLiveTickIntoCandles(initial, {
    symbol: "  ", epoch: 1_700_000_081, quote: 103,
  }, 60);
  assert.equal(result, initial);
});
