import test from "node:test";
import assert from "node:assert/strict";
import { getStrategyDefinition, isKnownStrategyId, listEnabledStrategies, STRATEGY_REGISTRY } from "../src/domain/strategy/registry";
import { STRATEGY_IDS } from "../src/domain/strategy/types";

test("registry contains exactly the implemented strategy identifiers", () => {
  assert.deepEqual(STRATEGY_REGISTRY.map(item => item.id).sort(), [...STRATEGY_IDS].sort());
  assert.equal(new Set(STRATEGY_REGISTRY.map(item => item.id)).size, STRATEGY_REGISTRY.length);
});

test("all current strategies remain research-only without independent validation claims", () => {
  for (const definition of STRATEGY_REGISTRY) {
    assert.equal(definition.maturity, "RESEARCH");
    assert.equal(definition.evidence, "PARTIALLY_TESTED");
    assert.notEqual(definition.evidence, "INDEPENDENTLY_VALIDATED");
    assert.equal(definition.minimumClosedCandles, 100);
  }
});

test("strategy lookup and enabled list are deterministic", () => {
  assert.equal(getStrategyDefinition("ema-pullback")?.name, "EMA Trend Pullback");
  assert.equal(listEnabledStrategies().length, 5);
  assert.equal(isKnownStrategyId("donchian-breakout"), true);
  assert.equal(isKnownStrategyId("fictional-agent"), false);
});
