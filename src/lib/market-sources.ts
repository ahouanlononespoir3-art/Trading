const TRADINGVIEW_SYMBOLS: Readonly<Record<string, string>> = Object.freeze({
  "Volatility 10 Index": "DERIV:VOLATILITY_10_INDEX",
  "Volatility 25 Index": "DERIV:VOLATILITY_25_INDEX",
  "Volatility 50 Index": "DERIV:VOLATILITY_50_INDEX",
  "Volatility 75 Index": "DERIV:VOLATILITY_75_INDEX",
  "Volatility 100 Index": "DERIV:VOLATILITY_100_INDEX",
  "Volatility 10 (1s)": "DERIV:VOLATILITY_10_1S_INDEX",
  "Volatility 25 (1s)": "DERIV:VOLATILITY_25_1S_INDEX",
  "Volatility 50 (1s)": "DERIV:VOLATILITY_50_1S_INDEX",
  "Volatility 75 (1s)": "DERIV:VOLATILITY_75_1S_INDEX",
  "Volatility 100 (1s)": "DERIV:VOLATILITY_100_1S_INDEX",
  "Boom 300": "DERIV:BOOM_300_INDEX",
  "Boom 500": "DERIV:BOOM_500_INDEX",
  "Boom 600": "DERIV:BOOM_600_INDEX",
  "Boom 900": "DERIV:BOOM_900_INDEX",
  "Crash 300": "DERIV:CRASH_300_INDEX",
  "Crash 500": "DERIV:CRASH_500_INDEX",
  "Crash 600": "DERIV:CRASH_600_INDEX",
  "Crash 900": "DERIV:CRASH_900_INDEX",
});

/**
 * Returns only exact TradingView symbols verified against TradingView's
 * public Deriv symbol pages. Unknown or ambiguous market names stay disabled.
 */
export function getTradingViewSymbol(marketName: string): string | null {
  return TRADINGVIEW_SYMBOLS[marketName] ?? null;
}

export function getSupportedTradingViewMarkets(): string[] {
  return Object.keys(TRADINGVIEW_SYMBOLS);
}
