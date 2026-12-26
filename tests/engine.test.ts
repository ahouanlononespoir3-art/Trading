import test from "node:test";
import assert from "node:assert/strict";
import { ema, rsi } from "../src/lib/engine/indicators";
import { evaluateStrategies } from "../src/lib/engine/strategies";
import { buildCollectiveCandidate } from "../src/lib/engine/collective";
import type { AgentValidation, CandidateSignal, StrategyEvaluation, StrategyId } from "../src/lib/engine/types";

test("EMA seeds with the first-period simple average", () => {
  const values = ema([1, 2, 3, 4], 3);
  assert.equal(Number.isNaN(values[0]), true);
  assert.equal(Number.isNaN(values[1]), true);
  assert.equal(values[2], 2);
  assert.ok(values[3] > values[2]);
});

test("RSI returns 100 for a continuous rise after warm-up", () => {
  const values = rsi(Array.from({ length: 20 }, (_, i) => i + 1), 14);
  assert.equal(values[14], 100);
  assert.equal(values[19], 100);
});

function candidate(symbol: string, strategyId: StrategyId, direction: "BUY" | "SELL" = "BUY"): CandidateSignal {
  const entry = 100;
  const riskDistance = 1;
  return {
    id: `${symbol}:${strategyId}:990`,
    symbol,
    displayName: symbol,
    strategyId,
    direction,
    entry,
    stopLoss: direction === "BUY" ? entry - riskDistance : entry + riskDistance,
    takeProfit: direction === "BUY" ? 101 : 99,
    riskDistance,
    createdAt: 990,
    validUntil: 1200,
    timeframeSeconds: 60,
    rationale: ["test fixture"],
    status: "CANDIDATE_ONLY",
    validation: "NOT_BACKTESTED",
  };
}

function evaluation(value: CandidateSignal): StrategyEvaluation {
  return { strategyId: value.strategyId, label: value.strategyId, candidate: value, reason: "" };
}

function validation(value: CandidateSignal): AgentValidation {
  return {
    strategyId: value.strategyId,
    symbol: value.symbol,
    regime: "trend",
    outOfSampleTrades: 60,
    profitFactor: 1.5,
    expectancyR: 0.2,
    maxDrawdownR: 8,
    validatedAt: 995,
    validationWindowDays: 30,
  };
}

test("collective engine requires independent strategies on the same symbol", () => {
  const a = candidate("R_100", "ema-pullback");
  const b = candidate("R_100", "rsi-reversal");
  const result = buildCollectiveCandidate([evaluation(a), evaluation(b)], [validation(a), validation(b)], 1000);
  assert.ok(result);
  assert.equal(result.symbol, "R_100");
  assert.equal(result.direction, "BUY");
  assert.equal(result.contributors.length, 2);
});

test("collective engine never combines candidates from different symbols", () => {
  const a = candidate("R_100", "ema-pullback");
  const b = candidate("R_50", "rsi-reversal");
  const result = buildCollectiveCandidate([evaluation(a), evaluation(b)], [validation(a), validation(b)], 1000);
  assert.equal(result, null);
});

test("collective engine does not count repeated evaluations as independent agents", () => {
  const a = candidate("R_100", "ema-pullback");
  const result = buildCollectiveCandidate([evaluation(a), evaluation(a)], [validation(a)], 1000);
  assert.equal(result, null);
});

test("collective engine rejects expired candidates", () => {
  const a = { ...candidate("R_100", "ema-pullback"), validUntil: 999 };
  const b = candidate("R_100", "rsi-reversal");
  const result = buildCollectiveCandidate([evaluation(a), evaluation(b)], [validation(a), validation(b)], 1000);
  assert.equal(result, null);
});

test("strategy engine refuses stale market snapshots", () => {
  const candles = Array.from({ length: 120 }, (_, i) => ({
    epoch: 1000 + i * 60,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
  }));
  const result = evaluateStrategies({
    symbol: "R_100",
    displayName: "Volatility 100 Index",
    timeframeSeconds: 60,
    candles,
    currentPrice: 100,
    lastTickEpoch: 999,
    receivedAt: 999,
  }, 1100);
  assert.equal(result.length, 5);
  assert.ok(result.every(item => item.candidate === null));
  assert.ok(result.every(item => item.reason.includes("ancienne")));
});

test("strategy engine excludes the still-open candle and refuses future data", () => {
  const now = 10000;
  const candles = Array.from({ length: 120 }, (_, i) => ({
    epoch: i < 99 ? now - (120 - i) * 60 : now + (i - 98) * 60,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
  }));
  const result = evaluateStrategies({
    symbol: "R_100",
    displayName: "Volatility 100 Index",
    timeframeSeconds: 60,
    candles,
    currentPrice: 100,
    lastTickEpoch: now - 1,
    receivedAt: now - 1,
  }, now);
  assert.ok(result.every(item => item.candidate === null));
  assert.ok(result.every(item => item.reason.includes("insuffisantes")));
});

test("strategy engine rejects incoherent OHLC candles", () => {
  const now = 10000;
  const candles = Array.from({ length: 120 }, (_, i) => ({
    epoch: 1000 + i * 60,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
  }));
  candles[30].high = 98;
  const result = evaluateStrategies({
    symbol: "R_100",
    displayName: "Volatility 100 Index",
    timeframeSeconds: 60,
    candles,
    currentPrice: 100,
    lastTickEpoch: now - 1,
    receivedAt: now - 1,
  }, now);
  assert.ok(result.every(item => item.candidate === null));
  assert.ok(result.every(item => item.reason.includes("OHLC invalide")));
});

test("strategy engine rejects a future live tick", () => {
  const now = 10000;
  const candles = Array.from({ length: 120 }, (_, i) => ({
    epoch: 1000 + i * 60,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
  }));
  const result = evaluateStrategies({
    symbol: "R_100",
    displayName: "Volatility 100 Index",
    timeframeSeconds: 60,
    candles,
    currentPrice: 100,
    lastTickEpoch: now + 10,
    receivedAt: now,
  }, now);
  assert.ok(result.every(item => item.candidate === null));
  assert.ok(result.every(item => item.reason.includes("horodatage")));
});

import { resolveTradeOutcome } from "../src/lib/engine/trade-outcome";

test("trade outcome records a single TP hit", () => {
  const c = candidate("R_100", "ema-pullback");
  const result = resolveTradeOutcome(c, [{epoch:1000,open:100,high:102,low:99.5,close:101.5}], 1100);
  assert.equal(result.status, "TP_HIT");
  if(result.status === "TP_HIT") assert.equal(result.resultR, 1);
});

test("trade outcome records an SL hit", () => {
  const c = candidate("R_100", "ema-pullback");
  const result = resolveTradeOutcome(c, [{epoch:1000,open:100,high:100.5,low:98.5,close:99}], 1100);
  assert.equal(result.status, "SL_HIT");
  if(result.status === "SL_HIT") assert.equal(result.resultR, -1);
});

test("trade outcome refuses to guess when TP and SL are in one candle", () => {
  const c = candidate("R_100", "ema-pullback");
  const result = resolveTradeOutcome(c, [{epoch:1000,open:100,high:102,low:98,close:100}], 1100);
  assert.equal(result.status, "AMBIGUOUS");
});

test("trade outcome ignores candles before candidate creation", () => {
  const c = candidate("R_100", "ema-pullback");
  const result = resolveTradeOutcome(c, [{epoch:900,open:100,high:102,low:98,close:100}], 1100);
  assert.equal(result.status, "OPEN");
});
