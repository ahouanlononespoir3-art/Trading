import test from "node:test";
import assert from "node:assert/strict";
import { ema, rsi } from "../src/lib/engine/indicators";
import { calculateRiskLevels, evaluateStrategies } from "../src/lib/engine/strategies";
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

test("RSI returns 50 for a perfectly flat market", () => {
  const values = rsi(Array.from({ length: 20 }, () => 100), 14);
  assert.equal(values[14], 50);
  assert.equal(values[19], 50);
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
  assert.ok(result.every(item => item.reason.includes("Bougie horodatée dans le futur.")));
});

test("strategy engine rejects future-dated candles even when enough older candles exist", () => {
  const now = 10000;
  const candles = Array.from({ length: 140 }, (_, i) => ({
    epoch: i < 139 ? now - (140 - i) * 60 : now + 60,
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
  assert.ok(result.every(item => item.reason.includes("Bougie horodatée dans le futur.")));
});

test("collective engine rejects non-positive stop and target prices", () => {
  const a = { ...candidate("R_100", "ema-pullback"), stopLoss: -1 };
  const b = { ...candidate("R_100", "rsi-reversal"), takeProfit: 0 };
  const result = buildCollectiveCandidate(
    [evaluation(a), evaluation(b)],
    [validation(a), validation(b)],
    1000,
  );
  assert.equal(result, null);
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
  const result = resolveTradeOutcome(c, [{epoch:1020,open:100,high:102,low:99.5,close:101.5}], 1100);
  assert.equal(result.status, "TP_HIT");
  if(result.status === "TP_HIT") assert.equal(result.resultR, 1);
});

test("trade outcome records an SL hit", () => {
  const c = candidate("R_100", "ema-pullback");
  const result = resolveTradeOutcome(c, [{epoch:1020,open:100,high:100.5,low:98.5,close:99}], 1100);
  assert.equal(result.status, "SL_HIT");
  if(result.status === "SL_HIT") assert.equal(result.resultR, -1);
});

test("trade outcome applies adverse opening gaps beyond the stop for BUY and SELL", () => {
  const buy = candidate("R_100", "ema-pullback", "BUY");
  const buyGap = resolveTradeOutcome(buy, [{epoch:1020,open:98.5,high:99,low:98,close:98.2}], 1100);
  assert.equal(buyGap.status, "SL_HIT");
  if (buyGap.status === "SL_HIT") {
    assert.equal(buyGap.exitPrice, 98.5);
    assert.equal(buyGap.resultR, -1.5);
  }

  const sell = candidate("R_100", "ema-pullback", "SELL");
  const sellGap = resolveTradeOutcome(sell, [{epoch:1020,open:101.5,high:101.7,low:101.2,close:101.6}], 1100);
  assert.equal(sellGap.status, "SL_HIT");
  if (sellGap.status === "SL_HIT") {
    assert.equal(sellGap.exitPrice, 101.5);
    assert.equal(sellGap.resultR, -1.5);
  }
});

test("target gaps are filled conservatively at the target, not at a better opening price", () => {
  const buy = candidate("R_100", "ema-pullback", "BUY");
  const result = resolveTradeOutcome(buy, [{epoch:1020,open:102,high:102.5,low:101.5,close:102.2}], 1100);
  assert.equal(result.status, "TP_HIT");
  if (result.status === "TP_HIT") {
    assert.equal(result.exitPrice, buy.takeProfit);
    assert.equal(result.resultR, 1);
  }
});

test("trade outcome refuses to guess when TP and SL are in one candle", () => {
  const c = candidate("R_100", "ema-pullback");
  const result = resolveTradeOutcome(c, [{epoch:1020,open:100,high:102,low:98,close:100}], 1100);
  assert.equal(result.status, "AMBIGUOUS");
});

test("trade outcome ignores candles before candidate creation", () => {
  const c = candidate("R_100", "ema-pullback");
  const result = resolveTradeOutcome(c, [{epoch:900,open:100,high:102,low:98,close:100}], 1100);
  assert.equal(result.status, "OPEN");
});

import { recordCandidate, updateJournalOutcome, summarizeJournal, parseJournal } from "../src/lib/engine/journal";

test("trade resolver ignores the candle containing the candidate entry", () => {
  const c = candidate("R_100", "ema-pullback");
  const result = resolveTradeOutcome(c, [
    {epoch:960,open:100,high:102,low:98,close:100},
    {epoch:1020,open:100,high:100.5,low:99.5,close:100},
  ], 1100);
  assert.equal(result.status, "OPEN");
});

test("trade resolver leaves gapped history open and retryable", () => {
  const c = candidate("R_100", "ema-pullback");
  const candles = [1020,1140].map(epoch => ({epoch,open:100,high:100.5,low:99.5,close:100}));
  const result = resolveTradeOutcome(c, candles, 1300);
  assert.equal(result.status, "OPEN");
  if(result.status === "OPEN") assert.ok(result.note?.includes("Trou"));
});

test("trade resolver does not expire a candidate without candle coverage", () => {
  const c = candidate("R_100", "ema-pullback");
  const result = resolveTradeOutcome(c, [], 1300);
  assert.equal(result.status, "OPEN");
});

test("trade resolver expires only after closed candles cover the validity window", () => {
  const c = candidate("R_100", "ema-pullback");
  const candles = [1020,1080,1140].map(epoch => ({epoch,open:100,high:100.5,low:99.5,close:100}));
  const result = resolveTradeOutcome(c, candles, 1300);
  assert.equal(result.status, "EXPIRED");
});

test("trade resolver marks a level touch in an expiry-crossing candle ambiguous", () => {
  const c = {...candidate("R_100", "ema-pullback"), validUntil:1170};
  const candles = [1020,1080].map(epoch => ({epoch,open:100,high:100.5,low:99.5,close:100}));
  candles.push({epoch:1140,open:100,high:102,low:99.5,close:101});
  const result = resolveTradeOutcome(c, candles, 1300);
  assert.equal(result.status, "AMBIGUOUS");
});

test("journal insertion is idempotent by candidate id", () => {
  const c = candidate("R_100", "ema-pullback");
  const once = recordCandidate([], c);
  const twice = recordCandidate(once, c);
  assert.equal(once.length, 1);
  assert.equal(twice.length, 1);
  assert.equal(twice[0].id, c.id);
});

test("journal terminal outcomes cannot be overwritten", () => {
  const c = candidate("R_100", "ema-pullback");
  const opened = recordCandidate([], c);
  const won = updateJournalOutcome(opened, c.id, {status:"TP_HIT",exitPrice:101,exitEpoch:1080,resultR:1}, 1080);
  const attemptedOverwrite = updateJournalOutcome(won, c.id, {status:"SL_HIT",exitPrice:99,exitEpoch:1140,resultR:-1}, 1140);
  assert.equal(attemptedOverwrite[0].status, "TP_HIT");
});

test("journal statistics exclude open and ambiguous trades from win rate", () => {
  const a = candidate("R_100", "ema-pullback");
  const b = candidate("R_50", "rsi-reversal");
  const c = candidate("R_75", "bollinger-reentry");
  let journal = recordCandidate([], a);
  journal = recordCandidate(journal, b);
  journal = recordCandidate(journal, c);
  journal = updateJournalOutcome(journal, a.id, {status:"TP_HIT",exitPrice:101,exitEpoch:1080,resultR:1}, 1080);
  journal = updateJournalOutcome(journal, b.id, {status:"SL_HIT",exitPrice:99,exitEpoch:1080,resultR:-1}, 1080);
  journal = updateJournalOutcome(journal, c.id, {status:"AMBIGUOUS",exitEpoch:1080,reason:"same candle"}, 1080);
  const stats = summarizeJournal(journal);
  assert.equal(stats.total, 3);
  assert.equal(stats.decided, 2);
  assert.equal(stats.winRatePercent, 50);
  assert.equal(stats.netR, 0);
  assert.equal(stats.open, 0);
  assert.equal(stats.ambiguous, 1);
});

test("journal parser safely rejects corrupt persisted data", () => {
  assert.deepEqual(parseJournal("{broken"), []);
  assert.deepEqual(parseJournal(JSON.stringify({not:"an array"})), []);
});


test("trade resolver refuses fractional candle timestamps instead of silently skipping them", () => {
  const c = candidate("R_100", "ema-pullback");
  const result = resolveTradeOutcome(c, [
    {epoch:1020.5,open:100,high:102,low:99,close:101},
    {epoch:1080,open:100,high:100.5,low:99.5,close:100},
  ], 1100);
  assert.equal(result.status, "OPEN");
  if (result.status === "OPEN") assert.ok(result.note?.includes("Horodatage"));
});

test("trade resolver refuses candle timestamps outside the timeframe grid", () => {
  const c = candidate("R_100", "ema-pullback");
  const result = resolveTradeOutcome(c, [
    {epoch:1021,open:100,high:102,low:99,close:101},
    {epoch:1080,open:100,high:100.5,low:99.5,close:100},
  ], 1100);
  assert.equal(result.status, "OPEN");
  if (result.status === "OPEN") assert.ok(result.note?.includes("non aligné"));
});


test("risk levels use recent swing structure and a reward-to-risk floor for BUY", () => {
  const candles = Array.from({ length: 25 }, (_, i) => ({
    epoch: 1_000 + i * 60,
    open: 100,
    high: i === 20 ? 104 : 102,
    low: i === 18 ? 98.5 : 99,
    close: 100,
  }));
  const levels = calculateRiskLevels(candles, 100, "BUY", 1);
  assert.ok(levels);
  assert.ok(levels.stopLoss < 98.5);
  assert.ok(levels.takeProfit > 100);
  assert.ok((levels.takeProfit - 100) / levels.riskDistance >= 1.8 - 1e-9);
  assert.ok((levels.takeProfit - 100) / levels.riskDistance <= 3 + 1e-9);
});

test("risk levels mirror structure for SELL", () => {
  const candles = Array.from({ length: 25 }, (_, i) => ({
    epoch: 1_000 + i * 60,
    open: 100,
    high: i === 18 ? 101.5 : 101,
    low: i === 20 ? 96 : 98,
    close: 100,
  }));
  const levels = calculateRiskLevels(candles, 100, "SELL", 1);
  assert.ok(levels);
  assert.ok(levels.stopLoss > 101.5);
  assert.ok(levels.takeProfit < 100);
  assert.ok((100 - levels.takeProfit) / levels.riskDistance >= 1.8 - 1e-9);
  assert.ok((100 - levels.takeProfit) / levels.riskDistance <= 3 + 1e-9);
});

test("risk model rejects a structural stop wider than three ATR", () => {
  const candles = Array.from({ length: 25 }, (_, i) => ({
    epoch: 1_000 + i * 60,
    open: 100,
    high: 101,
    low: i === 20 ? 90 : 99,
    close: 100,
  }));
  assert.equal(calculateRiskLevels(candles, 100, "BUY", 1), null);
});


test("journal parser rejects structurally corrupt candidates and impossible outcomes", () => {
  const c = candidate("R_100", "ema-pullback");
  const valid = recordCandidate([], c)[0];
  const malformedCandidate = {
    ...valid,
    candidate: { ...valid.candidate, entry: Number.NaN },
  };
  const impossibleWin = {
    ...valid,
    status: "TP_HIT",
    outcome: { status: "TP_HIT", exitPrice: -1, exitEpoch: 1080, resultR: 1 },
    updatedAt: 1080,
  };
  const mismatchedCreation = { ...valid, createdAt: valid.createdAt + 1 };
  const validSecond = { ...valid, id: "valid-second", candidate: { ...valid.candidate, id: "valid-second" } };
  const parsed = parseJournal(JSON.stringify([
    malformedCandidate, impossibleWin, mismatchedCreation, valid, validSecond, validSecond,
  ]));
  assert.deepEqual(parsed.map(item => item.id), [valid.id, "valid-second"]);
});

test("journal refuses invalid outcome updates and stale update timestamps", () => {
  const c = candidate("R_100", "ema-pullback");
  const opened = recordCandidate([], c);
  const invalid = updateJournalOutcome(
    opened, c.id, { status: "TP_HIT", exitPrice: -1, exitEpoch: 1080, resultR: 1 }, 1080,
  );
  assert.equal(invalid[0].status, "OPEN");
  const stale = updateJournalOutcome(
    opened, c.id, { status: "TP_HIT", exitPrice: 101, exitEpoch: 1080, resultR: 1 }, 980,
  );
  assert.equal(stale[0].status, "OPEN");
});


test("journal rejects candidate risk mismatches and outcomes unrelated to its levels", () => {
  const c = candidate("R_100", "ema-pullback");
  const opened = recordCandidate([], c);
  const wrongRisk = { ...c, riskDistance: 2 };
  assert.equal(recordCandidate([], wrongRisk).length, 0);

  const wrongTarget = updateJournalOutcome(
    opened, c.id, { status: "TP_HIT", exitPrice: 102, exitEpoch: 1080, resultR: 2 }, 1080,
  );
  assert.equal(wrongTarget[0].status, "OPEN");

  const wrongReturn = updateJournalOutcome(
    opened, c.id, { status: "TP_HIT", exitPrice: 101, exitEpoch: 1080, resultR: 0.5 }, 1080,
  );
  assert.equal(wrongReturn[0].status, "OPEN");

  const earlyExpiry = updateJournalOutcome(
    opened, c.id, { status: "EXPIRED", checkedThrough: 1100 }, 1100,
  );
  assert.equal(earlyExpiry[0].status, "OPEN");
});

test("journal accepts a correctly calculated target result and keeps terminal states immutable", () => {
  const c = candidate("R_100", "ema-pullback");
  const opened = recordCandidate([], c);
  const won = updateJournalOutcome(
    opened, c.id, { status: "TP_HIT", exitPrice: c.takeProfit, exitEpoch: 1080, resultR: 1 }, 1081,
  );
  assert.equal(won[0].status, "TP_HIT");
  const attemptedRewrite = updateJournalOutcome(
    won, c.id, { status: "SL_HIT", exitPrice: 99, exitEpoch: 1080, resultR: -1 }, 1082,
  );
  assert.equal(attemptedRewrite[0].status, "TP_HIT");
  assert.deepEqual(parseJournal(JSON.stringify(won)), won);
});


test("trade resolver refuses null candle rows without throwing", () => {
  const c = candidate("R_100", "ema-pullback");
  const result = resolveTradeOutcome(c, [null as never], 1100);
  assert.equal(result.status, "OPEN");
  if (result.status === "OPEN") assert.ok(result.note?.includes("Horodatage"));
});
