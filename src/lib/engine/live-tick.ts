import type { MarketCandle } from "./types";

export type LiveTick = {
  symbol: string;
  quote: number;
  epoch: number;
};

/** Validate and canonicalize the public Deriv tick payload before it reaches live state or charts. */
export function normalizeDerivTick(
  value: unknown,
  nowEpoch = Math.floor(Date.now() / 1000),
): LiveTick | null {
  if (!value || typeof value !== "object" || !Number.isFinite(nowEpoch)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.symbol !== "string" || !raw.symbol.trim()) return null;
  if (typeof raw.quote !== "number" || !Number.isFinite(raw.quote) || raw.quote <= 0) return null;
  if (typeof raw.epoch !== "number" || !Number.isSafeInteger(raw.epoch) || raw.epoch <= 0) return null;
  if (raw.epoch > nowEpoch + 2) return null;
  return { symbol: raw.symbol.trim(), quote: raw.quote, epoch: raw.epoch };
}

/**
 * Merge a tick into a timeframe's OHLC series.
 * Older buckets are ignored so delayed/out-of-order packets cannot rewind a chart.
 * The opening price of an existing candle is immutable.
 */
export function mergeLiveTickIntoCandles(
  candles: MarketCandle[],
  tick: LiveTick,
  timeframeSeconds: number,
  maximumCandles = 5_000,
  lastAcceptedEpoch = 0,
): MarketCandle[] {
  if (!Array.isArray(candles) || !tick || typeof tick.symbol !== "string" || !tick.symbol.trim() ||
      !Number.isSafeInteger(timeframeSeconds) || timeframeSeconds <= 0 ||
      !Number.isSafeInteger(maximumCandles) || maximumCandles < 1 ||
      !Number.isSafeInteger(tick.epoch) || tick.epoch <= 0 ||
      !Number.isSafeInteger(lastAcceptedEpoch) || lastAcceptedEpoch < 0 ||
      tick.epoch <= lastAcceptedEpoch ||
      !Number.isFinite(tick.quote) || tick.quote <= 0) return candles;

  // Refuse to build on a corrupt final candle: silently repairing it could
  // create plausible-looking OHLC data from an invalid history row.
  const last = candles.at(-1);
  if (last && (!Number.isSafeInteger(last.epoch) || last.epoch <= 0 ||
      last.epoch % timeframeSeconds !== 0 ||
      ![last.open, last.high, last.low, last.close].every(Number.isFinite) ||
      last.open <= 0 || last.high <= 0 || last.low <= 0 || last.close <= 0 ||
      last.high < Math.max(last.open, last.close, last.low) ||
      last.low > Math.min(last.open, last.close, last.high))) return candles;

  const bucket = Math.floor(tick.epoch / timeframeSeconds) * timeframeSeconds;
  if (last && bucket < last.epoch) return candles;

  if (last && bucket === last.epoch) {
    if (last.close === tick.quote && last.high >= tick.quote && last.low <= tick.quote) return candles;
    const next = [...candles];
    next[next.length - 1] = {
      ...last,
      high: Math.max(last.high, tick.quote),
      low: Math.min(last.low, tick.quote),
      close: tick.quote,
    };
    return next;
  }

  return [...candles, {
    epoch: bucket,
    open: tick.quote,
    high: tick.quote,
    low: tick.quote,
    close: tick.quote,
  }].slice(-maximumCandles);
}
