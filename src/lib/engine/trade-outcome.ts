import type { CandidateSignal, MarketCandle } from "./types";

export type TradeOutcome =
  | { status: "OPEN"; checkedThrough: number }
  | { status: "TP_HIT" | "SL_HIT"; exitPrice: number; exitEpoch: number; resultR: number }
  | { status: "AMBIGUOUS"; exitEpoch: number; reason: string };

/**
 * Resolves a candidate against candles strictly after its creation time.
 * If one candle spans both SL and TP, OHLC cannot reveal which was first;
 * return AMBIGUOUS instead of inventing an execution sequence.
 */
export function resolveTradeOutcome(
  candidate: CandidateSignal,
  candles: MarketCandle[],
  now: number,
): TradeOutcome {
  const { entry, stopLoss, takeProfit, riskDistance, direction, createdAt } = candidate;
  if (![entry, stopLoss, takeProfit, riskDistance, createdAt, now].every(Number.isFinite) ||
      entry <= 0 || stopLoss <= 0 || takeProfit <= 0 || riskDistance <= 0 ||
      (direction === "BUY" ? !(stopLoss < entry && entry < takeProfit) : !(takeProfit < entry && entry < stopLoss))) {
    return { status: "AMBIGUOUS", exitEpoch: createdAt, reason: "Niveaux de position invalides." };
  }
  const ordered = [...candles].filter(c => Number.isFinite(c.epoch) && c.epoch >= createdAt && c.epoch <= now)
    .sort((a, b) => a.epoch - b.epoch);
  let previous = -Infinity;
  for (const candle of ordered) {
    if (![candle.open, candle.high, candle.low, candle.close].every(Number.isFinite) ||
        candle.low <= 0 || candle.high < Math.max(candle.open, candle.close, candle.low) ||
        candle.low > Math.min(candle.open, candle.close, candle.high) || candle.epoch <= previous) {
      return { status: "AMBIGUOUS", exitEpoch: candle.epoch, reason: "Historique OHLC invalide ou désordonné." };
    }
    previous = candle.epoch;
    const stopTouched = direction === "BUY" ? candle.low <= stopLoss : candle.high >= stopLoss;
    const targetTouched = direction === "BUY" ? candle.high >= takeProfit : candle.low <= takeProfit;
    if (stopTouched && targetTouched) {
      return { status: "AMBIGUOUS", exitEpoch: candle.epoch, reason: "SL et TP présents dans la même bougie : leur ordre est inconnu." };
    }
    if (stopTouched) return { status: "SL_HIT", exitPrice: stopLoss, exitEpoch: candle.epoch, resultR: -1 };
    if (targetTouched) return { status: "TP_HIT", exitPrice: takeProfit, exitEpoch: candle.epoch, resultR: Math.abs(takeProfit - entry) / riskDistance };
  }
  return { status: "OPEN", checkedThrough: ordered.at(-1)?.epoch ?? createdAt };
}
