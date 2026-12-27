import test from "node:test";
import assert from "node:assert/strict";
import { buildDerivCatalogue, getSyntheticIndices, matchCatalogAlias, normalizeMarketLabel } from "../src/domain/market-data/catalog";

test("normalizes Deriv active_symbols into real instrument records", () => {
  const result = buildDerivCatalogue({ active_symbols: [
    { symbol: "R_100", display_name: "Volatility 100 Index", market: "synthetic_index", submarket: "random_index", exchange_is_open: true },
    { symbol: "frxEURUSD", display_name: "EUR/USD", market: "forex" },
  ] });
  assert.equal(result.invalidRows, 0);
  assert.equal(result.instruments.length, 2);
  assert.equal(getSyntheticIndices(result.instruments).length, 1);
  assert.equal(result.instruments[0].symbol, "frxEURUSD");
});

test("prefers Deriv underlying symbol metadata when supplied", () => {
  const result = buildDerivCatalogue([{ symbol: "display-code", underlying_symbol: "R_50", display_name: "Alias", underlying_symbol_name: "Volatility 50 Index", market: "synthetic_index" }]);
  assert.equal(result.instruments[0].symbol, "R_50");
  assert.equal(result.instruments[0].displayName, "Volatility 50 Index");
});

test("counts duplicate symbol codes and invalid catalogue rows", () => {
  const result = buildDerivCatalogue([
    { symbol: "R_100", display_name: "Volatility 100 Index", market: "synthetic_index" },
    { symbol: "R_100", display_name: "Duplicate", market: "synthetic_index" },
    { symbol: "", display_name: "Missing code", market: "synthetic_index" },
    null,
  ]);
  assert.equal(result.instruments.length, 1);
  assert.equal(result.duplicateSymbols, 1);
  assert.equal(result.invalidRows, 2);
});

test("matches aliases exactly after normalization", () => {
  const catalogue = buildDerivCatalogue([{ symbol: "R_100", display_name: "Volatility 100 Index", market: "synthetic_index" }]).instruments;
  assert.equal(normalizeMarketLabel("Volatility 100 Index"), "volatility100");
  const match = matchCatalogAlias(catalogue, ["Volatility 100"]);
  assert.equal(match.status, "MATCHED");
  if (match.status === "MATCHED") assert.equal(match.instrument.symbol, "R_100");
});

test("does not guess when an alias resolves to multiple instruments", () => {
  const catalogue = buildDerivCatalogue([
    { symbol: "R_100", display_name: "Volatility 100 Index", market: "synthetic_index" },
    { symbol: "1HZ100V", display_name: "Volatility 100 Index", market: "synthetic_index" },
  ]).instruments;
  assert.equal(matchCatalogAlias(catalogue, ["Volatility 100"]).status, "AMBIGUOUS");
});

test("reports missing aliases instead of fabricating symbols", () => {
  const result = matchCatalogAlias([], ["Volatility 200"]);
  assert.equal(result.status, "MISSING");
});
