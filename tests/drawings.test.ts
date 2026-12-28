import test from "node:test";
import assert from "node:assert/strict";
import { parseDrawings } from "../src/lib/engine/drawings";

const valid = {
  id: 123,
  kind: "long",
  symbol: "R_100",
  timeframe: "M15",
  x: 10,
  y: 20,
  w: 80,
  h: 100,
  startEpoch: 1_000,
  endEpoch: 2_000,
  topPrice: 105,
  bottomPrice: 95,
  entryPrice: 100,
};

test("drawing parser restores valid saved drawings", () => {
  assert.deepEqual(parseDrawings(JSON.stringify([valid])), [valid]);
});

test("drawing parser rejects malformed JSON and non-array payloads", () => {
  assert.deepEqual(parseDrawings("{"), []);
  assert.deepEqual(parseDrawings(JSON.stringify({ drawing: valid })), []);
  assert.deepEqual(parseDrawings(null), []);
});

test("drawing parser drops invalid geometry, unsupported timeframe and unsafe price levels", () => {
  const bad = [
    { ...valid, x: Number.NaN },
    { ...valid, timeframe: "M5" },
    { ...valid, symbol: "" },
    { ...valid, w: -1 },
    { ...valid, entryPrice: 0 },
    { ...valid, topPrice: 90 },
    { ...valid, id: Number.MAX_SAFE_INTEGER + 1 },
    { ...valid, source: "unknown" },
  ];
  assert.deepEqual(parseDrawings(JSON.stringify([valid, ...bad])), [valid]);
});

test("drawing parser removes duplicate identifiers and caps restored history", () => {
  const duplicates = parseDrawings(JSON.stringify([valid, { ...valid, x: 99 }]));
  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0].x, valid.x);
  const many = Array.from({ length: 520 }, (_, i) => ({ ...valid, id: i + 1, kind: "rectangle" }));
  assert.equal(parseDrawings(JSON.stringify(many)).length, 500);
});

test("long and short drawings require internally coherent risk zones", () => {
  assert.deepEqual(parseDrawings(JSON.stringify([{ ...valid, entryPrice: 110 }])), []);
  assert.deepEqual(parseDrawings(JSON.stringify([{ ...valid, bottomPrice: 105 }])), []);
  assert.deepEqual(parseDrawings(JSON.stringify([{ ...valid, kind: "short", entryPrice: 100 }])), []);
  assert.equal(parseDrawings(JSON.stringify([{ ...valid, kind: "short", topPrice: 105, bottomPrice: 95, entryPrice: 100 }])).length, 1);
});
