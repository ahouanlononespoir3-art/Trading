import test from "node:test";
import assert from "node:assert/strict";
import { convertFxRate, XOF_PER_EUR } from "../src/lib/engine/currency";
test("convertit entre les trois devises avec la parité XOF/EUR", () => {
  const usdToEur = 0.92, date = "2026-12-30";
  assert.equal(convertFxRate("EUR","XOF",usdToEur,date).rate, XOF_PER_EUR);
  assert.equal(convertFxRate("XOF","EUR",usdToEur,date).rate, 1/XOF_PER_EUR);
  assert.equal(convertFxRate("USD","EUR",usdToEur,date).rate, usdToEur);
  assert.equal(convertFxRate("EUR","USD",usdToEur,date).rate, 1/usdToEur);
  assert.equal(convertFxRate("USD","XOF",usdToEur,date).rate, usdToEur*XOF_PER_EUR);
  assert.equal(convertFxRate("XOF","USD",usdToEur,date).rate, 1/(usdToEur*XOF_PER_EUR));
});
test("refuse les cours FX invalides", () => {
  assert.throws(() => convertFxRate("USD","XOF",0,"2026-12-30"));
  assert.throws(() => convertFxRate("USD","XOF",0.9,"invalid"));
});
