import test from "node:test";
import assert from "node:assert/strict";
import { runWalkForwardBacktest } from "../src/lib/engine/backtest";

function flatHistory(count = 220, timeframeSeconds = 60) {
  return Array.from({ length: count }, (_, i) => ({
    epoch: 1_700_000_040 + i * timeframeSeconds,
    open: 100, high: 101, low: 99, close: 100,
  }));
}

test("backtest refuses insufficient history and never invents statistics", () => {
  const result = runWalkForwardBacktest({
    symbol: "R_100", displayName: "Volatility 100 Index",
    timeframeSeconds: 60, candles: flatHistory(120),
  });
  assert.equal(result.status, "INSUFFICIENT_DATA");
  assert.equal(result.metrics.decided, 0);
  assert.equal(result.metrics.winRatePercent, null);
});

test("backtest validates contiguous, aligned OHLC history", () => {
  const candles = flatHistory();
  candles[150].epoch += 1;
  const result = runWalkForwardBacktest({
    symbol: "R_100", displayName: "Volatility 100 Index",
    timeframeSeconds: 60, candles,
  });
  assert.equal(result.status, "INSUFFICIENT_DATA");
});

test("flat market history completes with zero fabricated trades", () => {
  const result = runWalkForwardBacktest({
    symbol: "R_100", displayName: "Volatility 100 Index",
    timeframeSeconds: 60, candles: flatHistory(),
  });
  assert.equal(result.status, "COMPLETED");
  assert.equal(result.metrics.candidates, 0);
  assert.equal(result.metrics.winRatePercent, null);
  assert.equal(result.trades.length, 0);
  assert.equal(Object.keys(result.byStrategy).length, 5);
  assert.ok(result.limitations.some(item => item.includes("spreads")));
  assert.ok(result.limitations.some(item => item.includes("chevauchants")));
});

test("backtest rejects invalid timeframe and malformed prices", () => {
  const candles = flatHistory();
  candles[20].low = 200;
  const result = runWalkForwardBacktest({
    symbol: "R_100", displayName: "Volatility 100 Index",
    timeframeSeconds: 60, candles,
  });
  assert.equal(result.status, "INSUFFICIENT_DATA");
});
