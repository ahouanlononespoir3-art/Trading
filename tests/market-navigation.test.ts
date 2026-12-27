import test from "node:test";
import assert from "node:assert/strict";
import { getNextMarketIndex } from "../src/lib/market-navigation";

const names = ["Volatility 10 Index", "Volatility 25 Index", "Boom 300"];

test("market navigation advances and wraps in both directions", () => {
  assert.equal(getNextMarketIndex(names, names[0], "ArrowRight"), 1);
  assert.equal(getNextMarketIndex(names, names[2], "ArrowRight"), 0);
  assert.equal(getNextMarketIndex(names, names[0], "ArrowLeft"), 2);
});

test("Home and End select the first and last visible markets", () => {
  assert.equal(getNextMarketIndex(names, names[1], "Home"), 0);
  assert.equal(getNextMarketIndex(names, names[1], "End"), 2);
});

test("a filtered-out selection enters from the requested edge", () => {
  assert.equal(getNextMarketIndex(names, "Crash 900", "ArrowRight"), 0);
  assert.equal(getNextMarketIndex(names, "Crash 900", "ArrowLeft"), 2);
});

test("an empty visible market list has no active index", () => {
  assert.equal(getNextMarketIndex([], "Volatility 10 Index", "ArrowRight"), -1);
});
