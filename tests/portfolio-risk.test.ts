import test from "node:test";
import assert from "node:assert/strict";
import { buildPortfolioRiskPlan } from "../src/lib/engine/portfolio-risk";
import type { CandidateSignal } from "../src/lib/engine/types";

function candidate(id: string, symbol: string, direction: "BUY" | "SELL" = "BUY"): CandidateSignal {
  return {
    id, symbol, displayName: symbol, strategyId: "ema-pullback", direction,
    entry: 100, stopLoss: direction === "BUY" ? 98 : 102,
    takeProfit: direction === "BUY" ? 104 : 96, riskDistance: 2,
    createdAt: 1_700_000_000, validUntil: 1_700_000_180, timeframeSeconds: 60,
    rationale: [], status: "CANDIDATE_ONLY", validation: "NOT_BACKTESTED",
  };
}

test("portfolio budget allocates risk to distinct symbols and respects aggregate cap", () => {
  const result = buildPortfolioRiskPlan({
    equity: 10_000, perTradeRiskPercent: 1, maxPortfolioRiskPercent: 2,
    candidates: [candidate("a", "R_100"), candidate("b", "R_75"), candidate("c", "R_50")],
  });
  assert.equal(result.status, "READY");
  assert.equal(result.allocations.length, 3);
  assert.equal(result.totalRiskBudget, 200);
  assert.equal(result.totalRiskPercent, 2);
  assert.equal(result.remainingRiskBudget, 0);
  assert.ok(result.allocations.every(item => Math.abs(item.riskBudget - 66.6666666667) < 1e-6));
});

test("portfolio budget deduplicates multiple strategies on the same symbol", () => {
  const result = buildPortfolioRiskPlan({
    equity: 5_000, perTradeRiskPercent: 0.5, maxPortfolioRiskPercent: 2,
    candidates: [candidate("a", "R_100"), candidate("b", "R_100", "SELL")],
  });
  assert.equal(result.allocations.length, 1);
  assert.equal(result.excluded.length, 1);
  assert.match(result.excluded[0].reason, /symbole/);
  assert.equal(result.totalRiskBudget, 25);
});

test("portfolio budget rejects invalid equity and risk settings", () => {
  const result = buildPortfolioRiskPlan({
    equity: 0, perTradeRiskPercent: 1, maxPortfolioRiskPercent: 2,
    candidates: [candidate("a", "R_100")],
  });
  assert.equal(result.status, "INVALID_INPUT");
  assert.equal(result.allocations.length, 0);
});

test("portfolio budget excludes malformed candidate levels", () => {
  const malformed = { ...candidate("a", "R_100"), riskDistance: 0.1 };
  const result = buildPortfolioRiskPlan({
    equity: 10_000, perTradeRiskPercent: 1, maxPortfolioRiskPercent: 2,
    candidates: [malformed],
  });
  assert.equal(result.status, "NO_CANDIDATES");
  assert.equal(result.excluded.length, 1);
});
