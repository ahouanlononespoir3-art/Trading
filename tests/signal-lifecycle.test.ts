import test from "node:test";
import assert from "node:assert/strict";
import { createSignalRecord, transitionSignal } from "../src/domain/signal/lifecycle";

function record() {
  const result = createSignalRecord({
    id: "R_100:ema-pullback:M15:1000000800",
    symbol: "R_100",
    timeframe: "M15",
    strategyId: "ema-pullback",
    strategyVersion: "0.1.0",
    source: "LIVE_ANALYSIS",
    createdAtEpoch: 1_000_000_800,
  });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

test("creates a detected signal with immutable provenance", () => {
  const value = record();
  assert.equal(value.status, "DETECTED");
  assert.equal(value.events.length, 1);
  assert.equal(value.events[0].from, null);
});

test("enforces the explicit review and paper tracking path", () => {
  const eligible = transitionSignal(record(), "ELIGIBLE", 1_000_000_801);
  assert.equal(eligible.ok, true);
  if (!eligible.ok) return;
  const tracking = transitionSignal(eligible.value, "TRACKING", 1_000_000_802);
  assert.equal(tracking.ok, true);
});

test("rejects skipping lifecycle stages and missing invalidation reasons", () => {
  const skipped = transitionSignal(record(), "TP_HIT", 1_000_000_801);
  assert.equal(skipped.ok, false);
  const invalidated = transitionSignal(record(), "INVALIDATED", 1_000_000_801);
  assert.equal(invalidated.ok, false);
});

test("terminal outcomes cannot be rewritten", () => {
  const tracking = transitionSignal(record(), "ELIGIBLE", 1_000_000_801);
  assert.equal(tracking.ok, true);
  if (!tracking.ok) return;
  const started = transitionSignal(tracking.value, "TRACKING", 1_000_000_802);
  assert.equal(started.ok, true);
  if (!started.ok) return;
  const hit = transitionSignal(started.value, "TP_HIT", 1_000_000_803);
  assert.equal(hit.ok, true);
  if (!hit.ok) return;
  const rewrite = transitionSignal(hit.value, "SL_HIT", 1_000_000_804);
  assert.equal(rewrite.ok, false);
});

test("rejects timestamps that move backwards", () => {
  const result = transitionSignal(record(), "ELIGIBLE", 1_000_000_799);
  assert.equal(result.ok, false);
});

test("rejects misaligned timeframe timestamps and unknown strategy ids", () => {
  const misaligned = createSignalRecord({
    id: "x", symbol: "R_100", timeframe: "M15", strategyId: "ema-pullback",
    strategyVersion: "0.1.0", source: "LIVE_ANALYSIS", createdAtEpoch: 1_000_000_801,
  });
  const unknown = createSignalRecord({
    id: "y", symbol: "R_100", timeframe: "M15", strategyId: "imaginary",
    strategyVersion: "0.1.0", source: "LIVE_ANALYSIS", createdAtEpoch: 1_000_000_800,
  });
  assert.equal(misaligned.ok, false);
  assert.equal(unknown.ok, false);
});
