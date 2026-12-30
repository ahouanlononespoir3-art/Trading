import test from "node:test";
import assert from "node:assert/strict";
import { addConfirmedSignal, changePortfolioCurrency, closeAtTarget, createVirtualPortfolio, markPositions, summarizePortfolio } from "../src/lib/engine/virtual-portfolio";

const allocation = { quantity: 2, riskBudget: 20, riskPercent: 1, pointValue: 1 };
const open = () => addConfirmedSignal(createVirtualPortfolio("DERIV", 2000, "XOF"), {
  engineId: "DERIV", signalId: "sig-1", symbol: "1HZ50V", side: "BUY",
  entry: 100, stopLoss: 90, takeProfit: 120, allocation, openedAt: "2026-12-29T00:00:00Z"
});
test("risk manager allocation is used unchanged; duplicate signals are idempotent", () => {
  const p = open();
  assert.equal(p.openPositions[0].quantity, 2);
  assert.equal(addConfirmedSignal(p, { engineId:"DERIV", signalId:"sig-1", symbol:"1HZ50V", side:"BUY", entry:100, stopLoss:90, takeProfit:120, allocation, openedAt:"2026-12-29T00:00:00Z" }).openPositions.length, 1);
});
test("engine isolation rejects cross-engine position", () => {
  assert.throws(() => addConfirmedSignal(createVirtualPortfolio("QUANT_1", 1000, "EUR"), {
    engineId:"DERIV", signalId:"x", symbol:"x", side:"BUY", entry:100, stopLoss:90, takeProfit:120, allocation, openedAt:"now"
  }), /Isolation/);
});
test("TP closure moves position to history and updates realized P/L", () => {
  const p = closeAtTarget(open(), "sig-1", 120, "2026-12-29T01:00:00Z", "TP");
  assert.equal(p.openPositions.length, 0);
  assert.equal(p.closedPositions.length, 1);
  assert.equal(p.realizedPnl, 40);
  assert.equal(summarizePortfolio(p).equity, 2040);
});
test("live quotes update floating P/L; currency selector is limited", () => {
  const p = markPositions(open(), { "1HZ50V": 105 });
  assert.equal(p.openPositions[0].floatingPnl, 10);
  assert.equal(changePortfolioCurrency(p, "XOF").currency, "XOF");
  assert.throws(() => changePortfolioCurrency(p, "EUR"), /Conversion FX/);
  assert.throws(() => changePortfolioCurrency(p, "GBP" as never), /Devise/);
});


test("virtual stop closure records an adverse gap at the observed quote", () => {
  const p = closeAtTarget(open(), "sig-1", 85, "2026-12-29T01:00:00Z", "SL");
  assert.equal(p.closedPositions[0].closePrice, 85);
  assert.equal(p.realizedPnl, -30);
  assert.equal(p.closedPositions[0].status, "CLOSED_SL");
});
