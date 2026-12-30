import { atr, bollinger, donchian, ema, rsi } from "./indicators";
import type { CandidateSignal, MarketSnapshot, StrategyEvaluation, StrategyId } from "./types";

const MIN_CANDLES = 100;
const MAX_TICK_AGE_SECONDS = 15;
const labels: Record<StrategyId, string> = {
  "ema-pullback": "EMA Trend Pullback",
  "rsi-reversal": "RSI Reversal",
  "bollinger-reentry": "Bollinger Re-entry",
  "donchian-breakout": "Donchian Breakout",
  "momentum-expansion": "Momentum Expansion",
};

function reject(strategyId: StrategyId, reason: string, timeframeSeconds?: number): StrategyEvaluation {
  return { strategyId, label: labels[strategyId], candidate: null, reason, timeframeSeconds };
}

/**
 * Keep a candidate valid for the next two complete candles after its entry candle.
 * Adding two intervals directly to an intra-candle tick would otherwise shorten
 * the effective lifetime by almost one full candle.
 */
export function candidateValidUntil(createdAt: number, timeframeSeconds: number): number {
  if (!Number.isSafeInteger(createdAt) || !Number.isSafeInteger(timeframeSeconds) || timeframeSeconds <= 0) {
    return Number.NaN;
  }
  const nextCandleStart = (Math.floor(createdAt / timeframeSeconds) + 1) * timeframeSeconds;
  return nextCandleStart + timeframeSeconds * 2;
}

/**
 * Structure-aware risk model. SL is placed beyond the recent swing with an ATR
 * safety buffer and a volatility floor. TP targets the opposing recent swing,
 * constrained to a 1.8R–3R envelope. A setup with an excessively wide structural
 * stop is rejected instead of silently widening risk.
 */
export function calculateRiskLevels(
  candles: MarketSnapshot["candles"],
  entry: number,
  direction: "BUY" | "SELL",
  atrValue: number,
): { stopLoss: number; takeProfit: number; riskDistance: number } | null {
  if (!Array.isArray(candles) || candles.length < 12 ||
      ![entry, atrValue].every(Number.isFinite) || entry <= 0 || atrValue <= 0) return null;
  const structure = candles.slice(-21, -1);
  if (structure.length < 10) return null;
  const swingLow = Math.min(...structure.map(c => c.low));
  const swingHigh = Math.max(...structure.map(c => c.high));
  const stopLoss = direction === "BUY"
    ? Math.min(entry - atrValue * 1.2, swingLow - atrValue * 0.15)
    : Math.max(entry + atrValue * 1.2, swingHigh + atrValue * 0.15);
  const riskDistance = Math.abs(entry - stopLoss);
  if (!Number.isFinite(riskDistance) || riskDistance < atrValue * 1.2 || riskDistance > atrValue * 3) return null;
  const structuralDistance = direction === "BUY" ? swingHigh - entry : entry - swingLow;
  const referenceDistance = structuralDistance > 0 ? structuralDistance : riskDistance * 2;
  const rewardDistance = Math.max(riskDistance * 1.8, Math.min(riskDistance * 3, referenceDistance));
  const takeProfit = direction === "BUY" ? entry + rewardDistance : entry - rewardDistance;
  if (![stopLoss, takeProfit].every(Number.isFinite) || stopLoss <= 0 || takeProfit <= 0) return null;
  return { stopLoss, takeProfit, riskDistance };
}

function buildCandidate(snapshot: MarketSnapshot, strategyId: StrategyId, direction: "BUY" | "SELL", atrValue: number, rationale: string[]): CandidateSignal | null {
  const last = snapshot.candles.at(-1);
  if (!last || !Number.isFinite(atrValue) || atrValue <= 0) return null;
  const entry = snapshot.currentPrice;
  // Reject a quote that has already travelled materially away from the setup candle close.
  if (Math.abs(snapshot.currentPrice - last.close) > atrValue * 0.25) return null;
  const levels = calculateRiskLevels(snapshot.candles, entry, direction, atrValue);
  if (!levels) return null;
  const { stopLoss, takeProfit, riskDistance } = levels;
  const createdAt = snapshot.lastTickEpoch;
  const validUntil = candidateValidUntil(createdAt, snapshot.timeframeSeconds);
  if (![entry, stopLoss, takeProfit, riskDistance, createdAt, validUntil].every(Number.isFinite) ||
      entry <= 0 || stopLoss <= 0 || takeProfit <= 0 || validUntil <= createdAt) return null;
  return {
    id: [snapshot.symbol, strategyId, direction, snapshot.timeframeSeconds, createdAt].join(":"),
    symbol: snapshot.symbol, displayName: snapshot.displayName, strategyId, direction,
    entry, stopLoss, takeProfit, riskDistance, createdAt,
    validUntil,
    timeframeSeconds: snapshot.timeframeSeconds,
    rationale: [...rationale, "SL derrière le swing récent avec marge ATR.", "TP basé sur la structure, cible entre 1,8R et 3R."],
    status: "CANDIDATE_ONLY", validation: "NOT_BACKTESTED",
  };
}

export function evaluateStrategies(snapshot: MarketSnapshot, now = Math.floor(Date.now() / 1000)): StrategyEvaluation[] {
  const { timeframeSeconds, lastTickEpoch, currentPrice } = snapshot;
  const base: StrategyId[] = ["ema-pullback", "rsi-reversal", "bollinger-reentry", "donchian-breakout", "momentum-expansion"];
  if (!snapshot.symbol || typeof snapshot.displayName !== "string" || !Number.isFinite(currentPrice) || currentPrice <= 0) {
    return base.map(id => reject(id, "Cours ou marché invalide.", timeframeSeconds));
  }
  if (!Number.isSafeInteger(timeframeSeconds) || timeframeSeconds < 1) {
    return base.map(id => reject(id, "Unité de temps invalide.", timeframeSeconds));
  }
  if (!Number.isFinite(snapshot.receivedAt) || snapshot.receivedAt > now + 2 || now - snapshot.receivedAt > 30) {
    return base.map(id => reject(id, "Réception de l’historique trop ancienne ou horodatage incohérent.", timeframeSeconds));
  }
  if (!Number.isSafeInteger(lastTickEpoch) || lastTickEpoch <= 0 || !Number.isFinite(now) ||
      now - lastTickEpoch > MAX_TICK_AGE_SECONDS || now < lastTickEpoch - 2) {
    return base.map(id => reject(id, "Flux de ticks périmé ou horodatage incohérent.", timeframeSeconds));
  }
  if (!Array.isArray(snapshot.candles)) return base.map(id => reject(id, "Historique OHLC indisponible.", timeframeSeconds));

  // Validate the entire received series before excluding the still-open candle.
  // Silently filtering malformed rows could hide a broken feed or duplicate timestamps.
  for (let i = 0; i < snapshot.candles.length; i++) {
    const c = snapshot.candles[i];
    if (!c || typeof c !== "object" || !Number.isSafeInteger(c.epoch) || c.epoch <= 0 ||
        ![c.open, c.high, c.low, c.close].every(Number.isFinite) ||
        c.open <= 0 || c.close <= 0 || c.low <= 0 ||
        c.high < Math.max(c.open, c.close, c.low) || c.low > Math.min(c.open, c.close, c.high)) {
      return base.map(id => reject(id, "Historique OHLC invalide.", timeframeSeconds));
    }
    if (c.epoch > now + 1) return base.map(id => reject(id, "Bougie horodatée dans le futur.", timeframeSeconds));
    if (i && c.epoch <= snapshot.candles[i - 1].epoch) {
      return base.map(id => reject(id, "Horodatages OHLC non croissants.", timeframeSeconds));
    }
    if (i && c.epoch - snapshot.candles[i - 1].epoch > Math.max(timeframeSeconds * 2, 72 * 60 * 60)) {
      return base.map(id => reject(id, "Trou détecté dans la série de bougies.", timeframeSeconds));
    }
  }

  const validCandles = snapshot.candles.filter(c => c.epoch + timeframeSeconds <= now + 1);
  if (validCandles.length < MIN_CANDLES) {
    return base.map(id => reject(id, `Bougies clôturées insuffisantes : ${validCandles.length}/${MIN_CANDLES}.`, timeframeSeconds));
  }
  const candles = validCandles;
  const closes = candles.map(c => c.close), last = candles.length - 1, prev = last - 1;
  const atrs = atr(candles, 14), a = atrs[last];
  if (!Number.isFinite(a) || a <= 0) return base.map(id => reject(id, "ATR indisponible ou nul.", timeframeSeconds));
  const output: StrategyEvaluation[] = [];
  const add = (id: StrategyId, direction: "BUY" | "SELL" | null, why: string[]) => {
    if (!direction) { output.push(reject(id, "Conditions d’entrée non réunies.", timeframeSeconds)); return; }
    const candidate = buildCandidate(snapshot, id, direction, a, why);
    output.push(candidate ? { strategyId:id, label:labels[id], candidate, reason:"Configuration détectée — candidate non validée.", timeframeSeconds } : reject(id, "Le prix a déjà trop dévié de l’entrée théorique ou les niveaux sont invalides.", timeframeSeconds));
  };

  const e20 = ema(closes,20), e50 = ema(closes,50);
  const trend = e20[last] > e50[last] && closes[prev] <= e20[prev] && closes[last] > e20[last] && candles[last].low <= e20[last]
    ? "BUY" : e20[last] < e50[last] && closes[prev] >= e20[prev] && closes[last] < e20[last] && candles[last].high >= e20[last] ? "SELL" : null;
  add("ema-pullback", trend, ["EMA 20 et EMA 50 alignées.", "Retour vers EMA 20 puis clôture dans le sens de la tendance."]);

  const rsis = rsi(closes,14);
  const reversal = rsis[last] < 25 && closes[last] > candles[prev].high ? "BUY" : rsis[last] > 75 && closes[last] < candles[prev].low ? "SELL" : null;
  add("rsi-reversal", reversal, ["RSI extrême.", "Clôture de confirmation au-delà de la bougie précédente."]);

  const bands = bollinger(closes,20,2);
  const reentry = closes[prev] < bands.lower[prev] && closes[last] > bands.lower[last] ? "BUY"
    : closes[prev] > bands.upper[prev] && closes[last] < bands.upper[last] ? "SELL" : null;
  add("bollinger-reentry", reentry, ["Réintégration des bandes de Bollinger après une clôture extérieure."]);

  const channel = donchian(candles,20);
  const breakout = closes[last] > channel.high[last] ? "BUY" : closes[last] < channel.low[last] ? "SELL" : null;
  add("donchian-breakout", breakout, ["Clôture au-delà du canal Donchian des 20 bougies précédentes."]);

  const momentum = closes[last] - closes[last-3];
  const expansion = momentum > a * 1.2 ? "BUY" : momentum < -a * 1.2 ? "SELL" : null;
  add("momentum-expansion", expansion, ["Déplacement directionnel récent supérieur à 1,2 ATR."]);
  return output;
}
