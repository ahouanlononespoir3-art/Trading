import test from "node:test";
import assert from "node:assert/strict";
import { summarizeMultiTimeframeAlignment } from "../src/lib/engine/multi-timeframe";

function evaluation(direction: "BUY"|"SELL", timeframeSeconds: number, strategyId: any = "ema-pullback") {
  return {
    strategyId, label: "EMA Trend Pullback", reason: "candidate",
    timeframeSeconds,
    candidate: {
      id: `x:${strategyId}:${direction}:${timeframeSeconds}`, symbol: "R_100",
      displayName: "Volatility 100 Index", strategyId, direction,
      entry: 100, stopLoss: 99, takeProfit: 102, riskDistance: 1,
      createdAt: 1000, validUntil: 2000, timeframeSeconds,
      rationale: [], status: "CANDIDATE_ONLY", validation: "NOT_BACKTESTED",
    },
  } as any;
}

test("requires distinct timeframe agreement, not repeated same-timeframe votes", () => {
  const result = summarizeMultiTimeframeAlignment([
    evaluation("BUY", 60), evaluation("BUY", 60), evaluation("BUY", 900),
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].state, "aligned");
  assert.deepEqual(result[0].alignedTimeframes, [60, 900]);
});

test("flags opposing timeframe directions instead of hiding conflict", () => {
  const result = summarizeMultiTimeframeAlignment([
    evaluation("BUY", 60), evaluation("SELL", 3600),
  ]);
  assert.equal(result[0].state, "conflict");
  assert.equal(result[0].direction, "MIXED");
});

test("does not treat rejected evaluations as opposite votes", () => {
  const buy = evaluation("BUY", 60);
  const rejected = { ...evaluation("SELL", 3600), candidate: null };
  const result = summarizeMultiTimeframeAlignment([buy, rejected]);
  assert.equal(result[0].state, "single");
  assert.equal(result[0].direction, "BUY");
});

test("keeps strategy and market groups separate and ignores invalid timeframes", () => {
  const first = evaluation("BUY", 60);
  const second = evaluation("BUY", 900, "rsi-reversal");
  const invalid = evaluation("SELL", 0);
  const result = summarizeMultiTimeframeAlignment([first, second, invalid]);
  assert.equal(result.length, 2);
  assert.ok(result.every(item => item.state === "single"));
});
