import test from "node:test";
import assert from "node:assert/strict";
import { getSupportedTradingViewMarkets, getTradingViewSymbol } from "../src/lib/market-sources";

test("all explicitly verified Deriv markets have exact TradingView symbols", () => {
  const markets = getSupportedTradingViewMarkets();
  assert.equal(markets.length, 18);
  for (const market of markets) {
    const symbol = getTradingViewSymbol(market);
    assert.ok(symbol, `Missing TradingView symbol for ${market}`);
    assert.match(symbol, /^DERIV:[A-Z0-9_]+$/);
  }
});

test("Volatility 1s and standard symbols remain distinct", () => {
  assert.equal(getTradingViewSymbol("Volatility 10 Index"), "DERIV:VOLATILITY_10_INDEX");
  assert.equal(getTradingViewSymbol("Volatility 10 (1s)"), "DERIV:VOLATILITY_10_1S_INDEX");
  assert.equal(getTradingViewSymbol("Volatility 100 (1s)"), "DERIV:VOLATILITY_100_1S_INDEX");
});

test("Boom and Crash symbols map to their own exact instruments", () => {
  assert.equal(getTradingViewSymbol("Boom 300"), "DERIV:BOOM_300_INDEX");
  assert.equal(getTradingViewSymbol("Crash 900"), "DERIV:CRASH_900_INDEX");
  assert.notEqual(getTradingViewSymbol("Boom 300"), getTradingViewSymbol("Crash 300"));
});

test("unknown or ambiguous markets never fall back to another symbol", () => {
  assert.equal(getTradingViewSymbol("Step Index 100"), null);
  assert.equal(getTradingViewSymbol("Range Break 100"), null);
  assert.equal(getTradingViewSymbol("Volatility 200 Index"), null);
  assert.equal(getTradingViewSymbol(""), null);
});
