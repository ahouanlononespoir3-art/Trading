import test from "node:test";
import assert from "node:assert/strict";
import { buildMarketScanPlan } from "../src/lib/engine/market-scan";

const timeframes = [
  { label: "M1", seconds: 60 },
  { label: "M15", seconds: 900 },
  { label: "H1", seconds: 3600 },
  { label: "H4", seconds: 14400 },
  { label: "D1", seconds: 86400 },
];

test("builds one task per fresh market and timeframe", () => {
  const markets = Array.from({ length: 20 }, (_, i) => ({
    name: "Market " + i, symbol: "SYM_" + i, price: 100 + i, epoch: 1_700_000_000,
  }));
  const plan = buildMarketScanPlan(markets, timeframes, 1_700_000_010);
  assert.equal(plan.eligibleMarkets, 20);
  assert.equal(plan.skippedMarkets, 0);
  assert.equal(plan.tasks.length, 100);
  assert.deepEqual(plan.tasks.slice(0, 5).map((task) => task.timeframeLabel), ["M1", "M15", "H1", "H4", "D1"]);
  assert.equal(plan.tasks[95].symbol, "SYM_19");
});

test("skips unknown, invalid, stale and future-dated quotes", () => {
  const markets = [
    { name: "No symbol", price: 100, epoch: 1_700_000_000 },
    { name: "Stale", symbol: "STALE", price: 100, epoch: 1_699_999_900 },
    { name: "Bad price", symbol: "BAD", price: Number.NaN, epoch: 1_700_000_000 },
    { name: "Future", symbol: "FUTURE", price: 100, epoch: 1_700_000_100 },
    { name: "Fresh", symbol: "FRESH", price: 100, epoch: 1_700_000_000 },
  ];
  const plan = buildMarketScanPlan(markets, timeframes, 1_700_000_010);
  assert.equal(plan.eligibleMarkets, 1);
  assert.equal(plan.skippedMarkets, 4);
  assert.equal(plan.tasks.length, 5);
  assert.ok(plan.tasks.every((task) => task.symbol === "FRESH"));
});

test("rejects invalid timeframes and unsafe clock inputs", () => {
  const market = [{ name: "Fresh", symbol: "R_10", price: 100, epoch: 1000 }];
  const plan = buildMarketScanPlan(market, [
    { label: "M1", seconds: 60 },
    { label: "invalid", seconds: 0 },
  ], 1005);
  assert.equal(plan.tasks.length, 1);
  const invalidClock = buildMarketScanPlan(market, timeframes, Number.NaN);
  assert.equal(invalidClock.tasks.length, 0);
  assert.equal(invalidClock.skippedMarkets, 1);
});
