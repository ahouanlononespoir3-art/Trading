import test from "node:test";
import assert from "node:assert/strict";
import { candidateValidUntil, evaluateStrategies } from "../src/lib/engine/strategies";
import type { MarketSnapshot } from "../src/lib/engine/types";

function snapshot(overrides: Partial<MarketSnapshot> = {}): MarketSnapshot {
  const now = 10_000;
  return {
    symbol: "R_100",
    displayName: "Volatility 100 Index",
    timeframeSeconds: 60,
    candles: Array.from({ length: 120 }, (_, i) => ({
      epoch: 1_000 + i * 60,
      open: 100,
      high: 101,
      low: 99,
      close: 100,
    })),
    currentPrice: 100,
    lastTickEpoch: now - 1,
    receivedAt: now - 1,
    ...overrides,
  };
}

test("candidate remains valid for two complete candles after its entry candle", () => {
  assert.equal(candidateValidUntil(1_234, 60), 1_380);
  assert.equal(candidateValidUntil(1_260, 60), 1_440);
});

test("candidate expiry rejects fractional or invalid timestamps", () => {
  assert.equal(Number.isNaN(candidateValidUntil(1_234.5, 60)), true);
  assert.equal(Number.isNaN(candidateValidUntil(1_234, 0)), true);
});

test("strategy engine rejects a non-finite live tick timestamp", () => {
  const result = evaluateStrategies(snapshot({ lastTickEpoch: Number.NaN }), 10_000);
  assert.ok(result.every(item => item.candidate === null));
  assert.ok(result.every(item => item.reason.includes("horodatage")));
});

test("strategy engine rejects fractional candle timestamps instead of filtering them", () => {
  const candles = snapshot().candles.map(c => ({ ...c }));
  candles[10].epoch += 0.5;
  const result = evaluateStrategies(snapshot({ candles }), 10_000);
  assert.ok(result.every(item => item.candidate === null));
  assert.ok(result.every(item => item.reason.includes("OHLC invalide")));
});

test("strategy engine rejects non-positive candle lows", () => {
  const candles = snapshot().candles.map(c => ({ ...c }));
  candles[10].low = 0;
  const result = evaluateStrategies(snapshot({ candles }), 10_000);
  assert.ok(result.every(item => item.candidate === null));
  assert.ok(result.every(item => item.reason.includes("OHLC invalide")));
});


test("strategy engine rejects null candle rows without throwing", () => {
  const candles = snapshot().candles.map(c => ({ ...c }));
  (candles as unknown[])[12] = null;
  const result = evaluateStrategies(snapshot({ candles }), 10_000);
  assert.ok(result.every(item => item.candidate === null));
  assert.ok(result.every(item => item.reason.includes("OHLC invalide")));
});
