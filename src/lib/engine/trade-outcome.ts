import type { CandidateSignal, MarketCandle } from "./types";

export type TradeOutcome =
  | { status: "OPEN"; checkedThrough: number; note?: string }
  | { status: "EXPIRED"; checkedThrough: number }
  | { status: "TP_HIT" | "SL_HIT"; exitPrice: number; exitEpoch: number; resultR: number }
  | { status: "AMBIGUOUS"; exitEpoch: number; reason: string };

/**
 * Uses only fully closed candles after the entry candle.
 * Stop gaps are filled at the worse candle open; target fills are conservatively capped at TP.
 * A candle straddling expiry cannot establish whether a touch happened in time.
 * Malformed timestamps are never silently discarded: doing so could turn a
 * damaged history into a falsely confirmed TP, SL, or expiration.
 */
export function resolveTradeOutcome(candidate: CandidateSignal, candles: MarketCandle[], now: number): TradeOutcome {
  const { entry, stopLoss, takeProfit, riskDistance, direction, createdAt, validUntil, timeframeSeconds } = candidate;
  if (![entry, stopLoss, takeProfit, riskDistance, createdAt, validUntil, timeframeSeconds, now].every(Number.isFinite) ||
      !Number.isSafeInteger(createdAt) || !Number.isSafeInteger(validUntil) ||
      !Number.isSafeInteger(timeframeSeconds) || entry <= 0 || stopLoss <= 0 || takeProfit <= 0 ||
      riskDistance <= 0 || timeframeSeconds <= 0 ||
      (direction !== "BUY" && direction !== "SELL") ||
      (direction === "BUY" ? !(stopLoss < entry && entry < takeProfit) : !(takeProfit < entry && entry < stopLoss))) {
    return { status: "AMBIGUOUS", exitEpoch: Number.isFinite(createdAt) ? createdAt : 0, reason: "Niveaux ou durée de position invalides." };
  }
  if (!Array.isArray(candles)) {
    return { status: "OPEN", checkedThrough: 0, note: "Historique absent ou invalide. Nouvelle vérification nécessaire." };
  }

  const firstFullyClosedStart = (Math.floor(createdAt / timeframeSeconds) + 1) * timeframeSeconds;
  for (const candle of candles) {
    if (!candle || typeof candle !== "object" || !Number.isSafeInteger(candle.epoch) || candle.epoch <= 0 ||
        candle.epoch % timeframeSeconds !== 0) {
      return { status: "OPEN", checkedThrough: firstFullyClosedStart, note: "Horodatage de bougie invalide ou non aligné. Résultat non confirmé." };
    }
  }

  const ordered = [...candles]
    .filter(c => c.epoch >= firstFullyClosedStart && c.epoch < validUntil && c.epoch + timeframeSeconds <= now)
    .sort((a, b) => a.epoch - b.epoch);
  if (ordered.length && ordered[0].epoch !== firstFullyClosedStart) {
    return { status: "OPEN", checkedThrough: ordered[0].epoch, note: "La première bougie après l’entrée manque dans l’historique. Nouvelle vérification nécessaire." };
  }
  let previous = -Infinity;
  for (const candle of ordered) {
    if (![candle.open, candle.high, candle.low, candle.close].every(Number.isFinite) ||
        candle.open <= 0 || candle.close <= 0 || candle.low <= 0 ||
        candle.high < Math.max(candle.open, candle.close, candle.low) ||
        candle.low > Math.min(candle.open, candle.close, candle.high) || candle.epoch <= previous) {
      return { status: "OPEN", checkedThrough: candle.epoch, note: "Bougie OHLC invalide. Nouvelle vérification nécessaire." };
    }
    if (previous !== -Infinity && candle.epoch - previous !== timeframeSeconds) {
      return { status: "OPEN", checkedThrough: candle.epoch, note: "Trou dans les bougies : résultat non confirmé. Nouvelle vérification nécessaire." };
    }
    previous = candle.epoch;
    const stopTouched = direction === "BUY" ? candle.low <= stopLoss : candle.high >= stopLoss;
    const targetTouched = direction === "BUY" ? candle.high >= takeProfit : candle.low <= takeProfit;
    const crossesExpiry = candle.epoch + timeframeSeconds > validUntil;
    if (crossesExpiry && (stopTouched || targetTouched)) {
      return { status: "AMBIGUOUS", exitEpoch: candle.epoch, reason: "La bougie traverse l’expiration et un niveau : l’ordre temporel est inconnu." };
    }
    if (stopTouched && targetTouched) return { status: "AMBIGUOUS", exitEpoch: candle.epoch, reason: "SL et TP présents dans la même bougie : leur ordre est inconnu." };
    if (stopTouched) {
      const exitPrice = direction === "BUY" ? Math.min(candle.open, stopLoss) : Math.max(candle.open, stopLoss);
      const resultR = direction === "BUY" ? (exitPrice - entry) / riskDistance : (entry - exitPrice) / riskDistance;
      return { status: "SL_HIT", exitPrice, exitEpoch: candle.epoch, resultR };
    }
    if (targetTouched) {
      const exitPrice = takeProfit;
      const resultR = direction === "BUY" ? (exitPrice - entry) / riskDistance : (entry - exitPrice) / riskDistance;
      return { status: "TP_HIT", exitPrice, exitEpoch: candle.epoch, resultR };
    }
  }
  const last = ordered.at(-1);
  const checkedThrough = last ? last.epoch + timeframeSeconds : firstFullyClosedStart;
  const expiryCovered = !!last && last.epoch + timeframeSeconds >= validUntil;
  return now >= validUntil && expiryCovered
    ? { status: "EXPIRED", checkedThrough }
    : { status: "OPEN", checkedThrough, note: now >= validUntil ? "Expiration non vérifiée : historique incomplet." : undefined };
}
