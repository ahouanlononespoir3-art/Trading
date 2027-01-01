import test from "node:test";
import assert from "node:assert/strict";
import { buildMarketScanPlan, getMarketScanHealth } from "../src/lib/engine/market-scan";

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


test("deduplicates repeated market symbols and keeps the freshest quote", () => {
  const plan = buildMarketScanPlan([
    { name: "R 100 old alias", symbol: "R_100", price: 100, epoch: 1_700_000_000 },
    { name: "Volatility 100 Index", symbol: "R_100", price: 101, epoch: 1_700_000_009 },
    { name: "Volatility 50 Index", symbol: "R_50", price: 50, epoch: 1_700_000_009 },
  ], [{ label: "M1", seconds: 60 }], 1_700_000_010);
  assert.equal(plan.eligibleMarkets, 2);
  assert.equal(plan.duplicateMarkets, 1);
  assert.equal(plan.skippedMarkets, 1);
  assert.equal(plan.tasks.find(task => task.symbol === "R_100")?.displayName, "Volatility 100 Index");
});

test("deduplicates equivalent timeframe durations", () => {
  const plan = buildMarketScanPlan(
    [{ name: "Fresh", symbol: "R_100", price: 100, epoch: 1_700_000_000 }],
    [
      { label: "M1", seconds: 60 },
      { label: "1 minute", seconds: 60 },
      { label: "M15", seconds: 900 },
    ],
    1_700_000_010,
  );
  assert.equal(plan.tasks.length, 2);
  assert.equal(plan.duplicateTimeframes, 1);
  assert.deepEqual(plan.tasks.map(task => task.timeframeLabel), ["M1", "M15"]);
});


test("uses the same 10% threshold for engine health as scan status", () => {
  assert.deepEqual(getMarketScanHealth(0, 25), {
    status: "idle", failureRatio: 0, lastError: null,
  });
  assert.deepEqual(getMarketScanHealth(2, 25), {
    status: "idle", failureRatio: 0.08, lastError: null,
  });
  assert.deepEqual(getMarketScanHealth(1, 10), {
    status: "degraded", failureRatio: 0.1, lastError: "1 tâches en échec sur 10",
  });
  assert.deepEqual(getMarketScanHealth(0, 0), {
    status: "degraded", failureRatio: 1, lastError: "Aucune tâche d'analyse exécutée.",
  });
});
