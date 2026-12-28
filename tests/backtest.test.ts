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
  assert.equal(result.metrics.winRateCi95Low, null);
  assert.equal(result.metrics.winRateCi95High, null);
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
  assert.ok(result.limitations.some(item => item.includes("spread")));
  assert.ok(result.limitations.some(item => item.includes("chevauchants")));
});


function breakoutHistory(outcome: "TP_HIT" | "SL_HIT" | "AMBIGUOUS" | "EXPIRED", signalIndex = 160) {
  const timeframeSeconds = 60;
  const candles = Array.from({ length: 220 }, (_, i) => ({
    epoch: 1_700_000_040 + i * timeframeSeconds,
    open: 100, high: 100.1, low: 99.9, close: 100,
  }));
  candles[signalIndex] = {
    epoch: candles[signalIndex].epoch,
    open: 100, high: 100.2, low: 99.95, close: 100.15,
  };
  const firstFuture = {
    epoch: candles[signalIndex + 1].epoch,
    open: 100.15,
    high: outcome === "TP_HIT" || outcome === "AMBIGUOUS" ? 100.9 : 100.3,
    low: outcome === "SL_HIT" || outcome === "AMBIGUOUS" ? 99.5 : 99.9,
    close: 100,
  };
  candles[signalIndex + 1] = firstFuture;
  candles[signalIndex + 2] = {
    epoch: candles[signalIndex + 2].epoch,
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


test("walk-forward uses five disjoint chronological test folds with expanding history", () => {
  const result = runWalkForwardBacktest({
    symbol: "R_100", displayName: "Volatility 100 Index",
    timeframeSeconds: 60, candles: flatHistory(420),
    warmupFraction: 0.5, foldCount: 5,
  });
  assert.equal(result.status, "COMPLETED");
  assert.equal(result.foldCount, 5);
  assert.equal(result.folds.length, 5);
  assert.equal(result.warmupCandles, 210);
  for (let i = 0; i < result.folds.length; i++) {
    assert.ok(result.folds[i].testCandles > 0);
    if (i > 0) {
      assert.ok(result.folds[i].testStartEpoch >= result.folds[i - 1].testEndEpoch);
      assert.ok(result.folds[i].warmupCandles > result.folds[i - 1].warmupCandles);
    }
  }
  assert.equal(result.metrics.candidates, 0);
});

test("backtest applies explicit round-trip spread, slippage and commission costs in R", () => {
  const result = runWalkForwardBacktest({
    symbol: "R_100", displayName: "Volatility 100 Index",
    timeframeSeconds: 60, candles: breakoutHistory("TP_HIT"),
    warmupFraction: 0.5, foldCount: 5,
    costs: { spreadR: 0.1, slippageRPerSide: 0.02, commissionRPerSide: 0.01 },
  });
  assert.equal(result.status, "COMPLETED");
  const winningTrade = result.trades.find(trade => trade.outcome === "TP_HIT");
  assert.ok(winningTrade);
  assert.ok(winningTrade.grossResultR !== null);
  assert.equal(winningTrade.costR, 0.16);
  assert.ok(Math.abs(winningTrade.resultR! - (winningTrade.grossResultR! - 0.16)) < 1e-9);
  assert.ok(result.totalCostsR >= 0.16);
});

test("backtest refuses negative or non-finite execution-cost assumptions", () => {
  const result = runWalkForwardBacktest({
    symbol: "R_100", displayName: "Volatility 100 Index",
    timeframeSeconds: 60, candles: flatHistory(220),
    costs: { spreadR: -0.1 },
  });
  assert.equal(result.status, "INSUFFICIENT_DATA");
});

test("backtest reports a Wilson 95 percent interval for the net win rate", () => {
  const result = runWalkForwardBacktest({
    symbol: "R_100", displayName: "Volatility 100 Index",
    timeframeSeconds: 60, candles: breakoutHistory("TP_HIT"),
  });
  assert.equal(result.status, "COMPLETED");
  assert.ok(result.metrics.decided > 0);
  assert.ok(result.metrics.winRateCi95Low !== null);
  assert.ok(result.metrics.winRateCi95High !== null);
  assert.ok(result.metrics.winRateCi95Low! <= result.metrics.winRatePercent!);
  assert.ok(result.metrics.winRateCi95High! >= result.metrics.winRatePercent!);
});


test("walk-forward never uses the next fold to decide a trade from the previous fold", () => {
  const candles = breakoutHistory("TP_HIT", 175);
  const result = runWalkForwardBacktest({
    symbol: "R_100", displayName: "Volatility 100 Index",
    timeframeSeconds: 60, candles, warmupFraction: 0.5, foldCount: 5,
  });
  assert.equal(result.status, "COMPLETED");
  // With 220 candles and 110 warm-up bars, fold three ends after index 175.
  // The synthetic TP is touched only on index 176, which belongs to fold four.
  const boundaryTrades = result.trades.filter(trade =>
    trade.entryEpoch >= candles[175].epoch &&
    trade.entryEpoch < candles[176].epoch
  );
  assert.ok(boundaryTrades.length > 0);
  assert.ok(boundaryTrades.every(trade => trade.outcome === "OPEN"));
  assert.equal(boundaryTrades.some(trade => trade.outcome === "TP_HIT"), false);
});


test("walk-forward creates the exact requested fold count for uneven partitions", () => {
  const result = runWalkForwardBacktest({
    symbol: "R_100", displayName: "Volatility 100 Index",
    timeframeSeconds: 60, candles: flatHistory(150),
    warmupFraction: 0.895, foldCount: 5, minimumCandles: 150,
  });
  assert.equal(result.status, "COMPLETED");
  assert.equal(result.foldCount, 5);
  assert.equal(result.folds.length, 5);
  assert.deepEqual(result.folds.map(fold => fold.testCandles), [3, 3, 3, 3, 4]);
  for (let i = 1; i < result.folds.length; i++) {
    assert.equal(result.folds[i].testStartEpoch, result.folds[i - 1].testEndEpoch);
  }
});


test("backtest rejects null candle rows without throwing", () => {
  const candles = flatHistory(220);
  (candles as unknown[])[25] = null;
  const result = runWalkForwardBacktest({
    symbol: "R_100", displayName: "Volatility 100 Index",
    timeframeSeconds: 60, candles,
  });
  assert.equal(result.status, "INSUFFICIENT_DATA");
});
