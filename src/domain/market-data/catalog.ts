import type { MarketInstrument } from "./types";

export type CatalogMatch =
  | { status: "MATCHED"; instrument: MarketInstrument }
  | { status: "AMBIGUOUS"; instruments: MarketInstrument[] }
  | { status: "MISSING" };

export type CatalogBuildResult = {
  instruments: MarketInstrument[];
  invalidRows: number;
  duplicateSymbols: number;
};

/** Stable comparison for catalogue labels; never derives or guesses a Deriv symbol code. */
export function normalizeMarketLabel(value: string): string {
  return value.toLocaleLowerCase("en")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\bindex\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Convert Deriv active_symbols payloads to a normalized, de-duplicated catalogue.
 * Invalid rows are counted; they are not silently converted into guessed instruments.
 */
export function buildDerivCatalogue(payload: unknown): CatalogBuildResult {
  const rows = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.active_symbols)
      ? payload.active_symbols
      : [];
  const bySymbol = new Map<string, MarketInstrument>();
  let invalidRows = 0;
  let duplicateSymbols = 0;

  for (const row of rows) {
    if (!isRecord(row)) { invalidRows++; continue; }
    const rawSymbol = typeof row.underlying_symbol === "string" && row.underlying_symbol.trim()
      ? row.underlying_symbol : row.symbol;
    const rawName = typeof row.underlying_symbol_name === "string" && row.underlying_symbol_name.trim()
      ? row.underlying_symbol_name : row.display_name;
    if (typeof rawSymbol !== "string" || !rawSymbol.trim() ||
        typeof rawName !== "string" || !rawName.trim() ||
        typeof row.market !== "string" || !row.market.trim()) {
      invalidRows++;
      continue;
    }
    const symbol = rawSymbol.trim();
    if (bySymbol.has(symbol)) { duplicateSymbols++; continue; }
    bySymbol.set(symbol, {
      symbol,
      displayName: rawName.trim(),
      market: row.market.trim().toLowerCase(),
      ...(typeof row.submarket === "string" && row.submarket.trim() ? { submarket: row.submarket.trim() } : {}),
      ...(typeof row.exchange_is_open === "boolean" ? { isTradingSuspended: !row.exchange_is_open } : {}),
    });
  }

  const instruments = [...bySymbol.values()].sort((a, b) =>
    (a.submarket ?? a.market).localeCompare(b.submarket ?? b.market) ||
    a.displayName.localeCompare(b.displayName) || a.symbol.localeCompare(b.symbol));
  return { instruments, invalidRows, duplicateSymbols };
}

export function getSyntheticIndices(catalogue: readonly MarketInstrument[]): MarketInstrument[] {
  return catalogue.filter(instrument => instrument.market === "synthetic_index");
}

/** Exact normalized alias matching; multiple matches are surfaced, never guessed. */
export function matchCatalogAlias(
  catalogue: readonly MarketInstrument[],
  aliases: readonly string[],
): CatalogMatch {
  const expected = new Set(aliases.map(normalizeMarketLabel).filter(Boolean));
  if (expected.size === 0) return { status: "MISSING" };
  const matches = catalogue.filter(instrument => expected.has(normalizeMarketLabel(instrument.displayName)));
  if (matches.length === 0) return { status: "MISSING" };
  if (matches.length === 1) return { status: "MATCHED", instrument: matches[0] };
  return { status: "AMBIGUOUS", instruments: matches };
}
