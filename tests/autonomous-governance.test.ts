import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluatePromotionGate,
  evaluateSuspensionGate,
  assertEngineIsolation,
  type PromotionEvidence,
} from "../src/lib/engine/autonomous-governance";

const metrics = { trades: 60, expectancyR: 0.18, profitFactor: 1.45, maxDrawdownR: 4, netR: 10.8 };
const evidence: PromotionEvidence = {
  discovery: { ...metrics },
  validation: { ...metrics, trades: 35 },
  holdout: { ...metrics, trades: 42 },
  stressedHoldout: { ...metrics, trades: 42, expectancyR: 0.07, profitFactor: 1.12, netR: 2.94 },
  walkForward: [0, 1, 2].map(() => ({ trades: 20, expectancyR: 0.1, profitFactor: 1.3, maxDrawdownR: 3 })),
  paper: { ...metrics, trades: 45, observedDays: 18, distinctSessions: 18, dataQualityPass: true, executionModelPass: true },
  testedSymbols: ["R_10", "R_25"],
  testedTimeframes: [60, 300],
  dataAsOf: 1_800_000_000_000,
};

test("promotion requires independent samples, walk-forward and paper evidence", () => {
  const decision = evaluatePromotionGate("DERIV", evidence, evidence.dataAsOf);
  assert.equal(decision.approved, true);
  assert.equal(decision.reasons.length, 0);
  assert.equal(decision.evidenceDigest.length, 8);
});

test("promotion rejects weak stress results and stale data", () => {
  const weak = { ...evidence, stressedHoldout: { ...evidence.stressedHoldout, expectancyR: -0.01 }, dataAsOf: 1 };
  const decision = evaluatePromotionGate("QUANT_1", weak, evidence.dataAsOf);
  assert.equal(decision.approved, false);
  assert.ok(decision.reasons.some(reason => reason.includes("stress")));
  assert.ok(decision.reasons.some(reason => reason.includes("anciennes")));
});

test("engine namespace isolation rejects cross-engine records", () => {
  assert.doesNotThrow(() => assertEngineIsolation("DERIV", "DERIV"));
  assert.throws(() => assertEngineIsolation("DERIV", "QUANT_1"), /Violation d'isolation/);
});

test("degraded or stale active strategies are suspended", () => {
  const stale = evaluateSuspensionGate({
    recentTrades: 25, expectancyR: 0.1, profitFactor: 1.3, maxDrawdownR: 2,
    dataFresh: false, consecutiveErrors: 0,
  });
  assert.equal(stale.suspend, true);
  const degraded = evaluateSuspensionGate({
    recentTrades: 25, expectancyR: -0.1, profitFactor: 0.7, maxDrawdownR: 10,
    dataFresh: true, consecutiveErrors: 0,
  });
  assert.equal(degraded.suspend, true);
  assert.ok(degraded.reasons.length >= 3);
});

test("invalid monitoring evidence fails closed", () => {
  const decision = evaluateSuspensionGate({
    recentTrades: -1, expectancyR: Number.NaN, profitFactor: 1, maxDrawdownR: 0,
    dataFresh: true, consecutiveErrors: 0,
  });
  assert.equal(decision.suspend, true);
});
