import test from "node:test";
import assert from "node:assert/strict";
import { runQuantMlResearch } from "../src/lib/engine/quant-ml";

function history(count = 420) {
  return Array.from({ length: count }, (_, i) => {
    const close = 100 + i * 0.025 + Math.sin(i / 5) * 0.3;
    const previous = i ? 100 + (i - 1) * 0.025 + Math.sin((i - 1) / 5) * 0.3 : close;
    return {
      epoch: 1_700_000_040 + i * 60,
      open: previous, high: Math.max(previous, close) + 0.08,
      low: Math.min(previous, close) - 0.08, close,
    };
  });
}

test("ML research refuses short histories", () => {
  const result = runQuantMlResearch(history(100));
  assert.equal(result.status, "INSUFFICIENT_DATA");
  assert.equal(result.approvedForResearch, false);
});

test("ML research uses chronological train, calibration and final test partitions", () => {
  const result = runQuantMlResearch(history());
  assert.equal(result.status, "COMPLETED");
  assert.ok(result.trainSamples >= 100);
  assert.ok(result.tuningSamples >= 30);
  assert.ok(result.testSamples >= 30);
  assert.ok(result.brierScore !== null && result.brierScore >= 0 && result.brierScore <= 1);
  assert.ok(result.baselineBrierScore !== null);
  assert.equal(result.approvedForResearch, (result.relativeBrierImprovementPercent ?? -Infinity) >= 2);
  assert.equal(result.featureNames.length, 5);
});

test("ML research rejects malformed OHLC and non-increasing timestamps", () => {
  const candles = history();
  candles[40].high = 1;
  assert.equal(runQuantMlResearch(candles).status, "INSUFFICIENT_DATA");
  const duplicate = history();
  duplicate[100].epoch = duplicate[99].epoch;
  assert.equal(runQuantMlResearch(duplicate).status, "INSUFFICIENT_DATA");
});
