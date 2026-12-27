import test from "node:test";
import assert from "node:assert/strict";
import { inspectCandleSeries } from "../src/domain/market-data/quality";
import type { MarketCandle } from "../src/domain/market-data/types";

function series(count: number, timeframeSeconds = 60): MarketCandle[] {
  return Array.from({ length: count }, (_, i) => ({
    epoch: 1_000_000_020 + i * timeframeSeconds,
    open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i,
  }));
}

test("accepts a chronological, closed OHLC series", () => {
  const candles = series(3);
  const result = inspectCandleSeries(candles, 60, { nowEpoch: candles[2].epoch + 60, minimumClosedCandles: 3 });
  assert.equal(result.status, "GOOD");
  assert.equal(result.usable, true);
  assert.equal(result.closedCandles, 3);
});

test("reports an open candle without treating it as closed evidence", () => {
  const candles = series(3);
  const result = inspectCandleSeries(candles, 60, { nowEpoch: candles[2].epoch + 10, minimumClosedCandles: 2 });
  assert.equal(result.status, "INCOMPLETE");
  assert.equal(result.closedCandles, 2);
  assert.ok(result.issues.some(issue => issue.code === "OPEN_CANDLE"));
});

test("rejects malformed OHLC instead of silently dropping the row", () => {
  const candles = series(3);
  candles[1] = { ...candles[1], high: 1 };
  const result = inspectCandleSeries(candles, 60, { nowEpoch: candles[2].epoch + 60 });
  assert.equal(result.status, "INVALID");
  assert.ok(result.issues.some(issue => issue.code === "INVALID_OHLC"));
});

test("detects duplicates and out-of-order timestamps", () => {
  const candles = series(3);
  candles[1] = { ...candles[1], epoch: candles[0].epoch };
  const result = inspectCandleSeries(candles, 60, { nowEpoch: candles[2].epoch + 60 });
  assert.equal(result.status, "INVALID");
  assert.ok(result.issues.some(issue => issue.code === "DUPLICATE_TIMESTAMP"));
});

test("reports tolerated gaps as degraded and large gaps as incomplete", () => {
  const candles = series(3);
  candles[2] = { ...candles[2], epoch: candles[1].epoch + 120 };
  const degraded = inspectCandleSeries(candles, 60, { nowEpoch: candles[2].epoch + 60, maximumGapIntervals: 2 });
  assert.equal(degraded.status, "DEGRADED");
  const incomplete = inspectCandleSeries(candles, 60, { nowEpoch: candles[2].epoch + 60, maximumGapIntervals: 1 });
  assert.equal(incomplete.status, "INCOMPLETE");
});

test("rejects invalid timeframe configuration", () => {
  const result = inspectCandleSeries(series(2), 0, { nowEpoch: 1_000_000_200 });
  assert.equal(result.status, "INVALID");
  assert.equal(result.issues[0].code, "INVALID_TIMEFRAME");
});
