import type { MarketCandle } from "./types";

function assertPeriod(period: number, name: string): void {
  if (!Number.isSafeInteger(period) || period < 1) {
    throw new Error(`La période ${name} doit être un entier positif.`);
  }
}

function assertFiniteSeries(values: number[], name: string): void {
  if (!Array.isArray(values) || values.some(value => !Number.isFinite(value))) {
    throw new Error(`La série ${name} contient des valeurs invalides.`);
  }
}

function assertCandles(candles: MarketCandle[], name: string): void {
  if (!Array.isArray(candles) || candles.some(c =>
    !c || ![c.high, c.low, c.close].every(Number.isFinite) ||
    c.low <= 0 || c.close <= 0 || c.high < Math.max(c.low, c.close)
  )) {
    throw new Error(`Les bougies ${name} contiennent des valeurs OHLC invalides.`);
  }
}

export function ema(values: number[], period: number): number[] {
  assertPeriod(period, "EMA");
  assertFiniteSeries(values, "EMA");
  const out = Array<number>(values.length).fill(Number.NaN);
  if (values.length < period) return out;
  const alpha = 2 / (period + 1);
  let value = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = value;
  for (let i = period; i < values.length; i++) {
    value = values[i] * alpha + value * (1 - alpha);
    out[i] = value;
  }
  return out;
}

export function rsi(values: number[], period = 14): number[] {
  assertPeriod(period, "RSI");
  assertFiniteSeries(values, "RSI");
  const out = Array<number>(values.length).fill(Number.NaN);
  if (values.length <= period) return out;
  let gains = 0, losses = 0;
  for (let i = 1; i <= period; i++) {
    const change = values[i] - values[i - 1];
    gains += Math.max(change, 0);
    losses += Math.max(-change, 0);
  }
  let avgGain = gains / period, avgLoss = losses / period;
  out[period] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(change, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-change, 0)) / period;
    out[i] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export function atr(candles: MarketCandle[], period = 14): number[] {
  assertPeriod(period, "ATR");
  assertCandles(candles, "ATR");
  const tr = candles.map((c, i) => {
    if (i === 0) return c.high - c.low;
    const prev = candles[i - 1].close;
    return Math.max(c.high - c.low, Math.abs(c.high - prev), Math.abs(c.low - prev));
  });
  const out = Array<number>(candles.length).fill(Number.NaN);
  if (candles.length < period) return out;
  let value = tr.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = value;
  for (let i = period; i < tr.length; i++) {
    value = (value * (period - 1) + tr[i]) / period;
    out[i] = value;
  }
  return out;
}

export function bollinger(values: number[], period = 20, deviations = 2) {
  assertPeriod(period, "Bollinger");
  assertFiniteSeries(values, "Bollinger");
  if (!Number.isFinite(deviations) || deviations < 0) {
    throw new Error("Les écarts-types Bollinger doivent être positifs ou nuls.");
  }
  const middle = Array<number>(values.length).fill(Number.NaN);
  const upper = [...middle], lower = [...middle];
  for (let i = period - 1; i < values.length; i++) {
    const window = values.slice(i - period + 1, i + 1);
    const mean = window.reduce((a, b) => a + b, 0) / period;
    const variance = window.reduce((a, b) => a + (b - mean) ** 2, 0) / period;
    const sd = Math.sqrt(variance);
    middle[i] = mean; upper[i] = mean + deviations * sd; lower[i] = mean - deviations * sd;
  }
  return { middle, upper, lower };
}

export function donchian(candles: MarketCandle[], period = 20) {
  assertPeriod(period, "Donchian");
  assertCandles(candles, "Donchian");
  const high = Array<number>(candles.length).fill(Number.NaN);
  const low = [...high];
  for (let i = period; i < candles.length; i++) {
    const window = candles.slice(i - period, i);
    high[i] = Math.max(...window.map(c => c.high));
    low[i] = Math.min(...window.map(c => c.low));
  }
  return { high, low };
}
