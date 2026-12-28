import test from "node:test";
import assert from "node:assert/strict";
import { atr, bollinger, donchian, ema, rsi } from "../src/lib/engine/indicators";
import type { MarketCandle } from "../src/lib/engine/types";

const candles: MarketCandle[] = Array.from({ length: 25 }, (_, i) => ({
  epoch: 1_000 + i * 60,
  open: 100 + i,
  high: 102 + i,
  low: 99 + i,
  close: 101 + i,
}));

test("indicators reject zero, fractional and non-finite periods", () => {
  for (const period of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => ema([1, 2, 3], period));
    assert.throws(() => rsi([1, 2, 3], period));
    assert.throws(() => atr(candles, period));
    assert.throws(() => bollinger([1, 2, 3], period));
    assert.throws(() => donchian(candles, period));
  }
});

test("indicators reject non-finite price series", () => {
  for (const values of [[1, Number.NaN, 3], [1, Number.POSITIVE_INFINITY], [Number.NEGATIVE_INFINITY]]) {
    assert.throws(() => ema(values, 2));
    assert.throws(() => rsi(values, 2));
    assert.throws(() => bollinger(values, 2));
  }
});

test("Bollinger rejects negative or non-finite deviations", () => {
  assert.throws(() => bollinger([1, 2, 3], 2, -1));
  assert.throws(() => bollinger([1, 2, 3], 2, Number.NaN));
});

test("ATR and Donchian reject malformed OHLC values", () => {
  const invalid = candles.map(c => ({ ...c }));
  invalid[5].high = invalid[5].low - 1;
  assert.throws(() => atr(invalid, 3));
  assert.throws(() => donchian(invalid, 3));
});

test("indicator warm-up and rolling windows remain correctly aligned", () => {
  const e = ema([1, 2, 3, 4], 3);
  assert.ok(Number.isNaN(e[0]));
  assert.ok(Number.isNaN(e[1]));
  assert.equal(e[2], 2);
  const bands = bollinger([1, 2, 3], 2, 2);
  assert.ok(Number.isNaN(bands.middle[0]));
  assert.equal(bands.middle[1], 1.5);
  const channel = donchian(candles, 3);
  assert.ok(Number.isNaN(channel.high[2]));
  assert.equal(channel.high[3], Math.max(candles[0].high, candles[1].high, candles[2].high));
  const ranges = atr(candles, 3);
  assert.ok(Number.isNaN(ranges[1]));
  assert.ok(Number.isFinite(ranges[2]));
});
