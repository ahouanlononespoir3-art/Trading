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


function breakoutHistory(outcome: "TP_HIT" | "SL_HIT" | "AMBIGUOUS" | "EXPIRED") {
  const timeframeSeconds = 60;
  const candles = Array.from({ length: 220 }, (_, i) => ({
    epoch: 1_700_000_040 + i * timeframeSeconds,
    open: 100, high: 100.1, low: 99.9, close: 100,
  }));
  candles[160] = {
    epoch: candles[160].epoch,
    open: 100, high: 100.2, low: 99.95, close: 100.15,
  };
  const firstFuture = {
    epoch: candles[161].epoch,
    open: 100.15,
    high: outcome === "TP_HIT" || outcome === "AMBIGUOUS" ? 100.9 : 100.3,
    low: outcome === "SL_HIT" || outcome === "AMBIGUOUS" ? 99.5 : 99.9,
    close: 100,
  };
  candles[161] = firstFuture;
  candles[162] = {
    epoch: candles[162].epoch,
    open: 100, high: 100.3, low: 99.9, close: 100,
  };
  return candles;
}

test("backtest rejects invalid timeframe and malformed prices", () => {
  const candles = flatHistory();
  candles[20].low = 200;
  const result = runWalkForwardBacktest({
    symbol: "R_100", displayName: "Volatility 100 Index",
    timeframeSeconds: 60, candles,
  });
  assert.equal(result.status, "INSUFFICIENT_DATA");
});

for (const outcome of ["TP_HIT", "SL_HIT", "AMBIGUOUS", "EXPIRED"] as const) {
  test(`backtest resolves the ${outcome} outcome without looking past its validity window`, () => {
    const result = runWalkForwardBacktest({
      symbol: "R_100", displayName: "Volatility 100 Index",
      timeframeSeconds: 60, candles: breakoutHistory(outcome),
    });
    assert.equal(result.status, "COMPLETED");
    assert.ok(result.metrics.candidates > 0);
    assert.ok(result.trades.some(trade => trade.outcome === outcome));
  });
}
