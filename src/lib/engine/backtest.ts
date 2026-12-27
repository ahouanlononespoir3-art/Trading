import { evaluateStrategies } from "./strategies";
import { resolveTradeOutcome } from "./trade-outcome";
import type { MarketCandle, StrategyId } from "./types";

export type BacktestTrade = {
  id: string;
  strategyId: StrategyId;
  direction: "BUY" | "SELL";
  entryEpoch: number;
  validUntil: number;
  outcome: "TP_HIT" | "SL_HIT" | "EXPIRED" | "AMBIGUOUS" | "OPEN";
  resultR: number | null;
  exitEpoch: number | null;
};

export type BacktestMetrics = {
  candidates: number;
  decided: number;
  wins: number;
  losses: number;
  expired: number;
  ambiguous: number;
  open: number;
  winRatePercent: number | null;
  profitFactor: number | null;
  expectancyR: number | null;
  netR: number;
  maxDrawdownR: number;
};

export type WalkForwardBacktestResult = {
  status: "INSUFFICIENT_DATA" | "COMPLETED";
  symbol: string;
  timeframeSeconds: number;
  totalCandles: number;
  warmupCandles: number;
  testStartEpoch: number | null;
  testEndEpoch: number | null;
  trades: BacktestTrade[];
  metrics: BacktestMetrics;
  byStrategy: Record<StrategyId, BacktestMetrics>;
  limitations: string[];
};

const STRATEGIES: StrategyId[] = [
  "ema-pullback", "rsi-reversal", "bollinger-reentry", "donchian-breakout", "momentum-expansion",
];

function emptyMetrics(): BacktestMetrics {
  return {
    candidates: 0, decided: 0, wins: 0, losses: 0, expired: 0, ambiguous: 0, open: 0,
    winRatePercent: null, profitFactor: null, expectancyR: null, netR: 0, maxDrawdownR: 0,
  };
}

function metricsFor(trades: BacktestTrade[]): BacktestMetrics {
  const result = emptyMetrics();
  result.candidates = trades.length;
  const decided = trades.filter(t => t.outcome === "TP_HIT" || t.outcome === "SL_HIT");
  const returns = decided.map(t => t.resultR ?? 0);
  result.wins = trades.filter(t => t.outcome === "TP_HIT").length;
  result.losses = trades.filter(t => t.outcome === "SL_HIT").length;
  result.expired = trades.filter(t => t.outcome === "EXPIRED").length;
  result.ambiguous = trades.filter(t => t.outcome === "AMBIGUOUS").length;
  result.open = trades.filter(t => t.outcome === "OPEN").length;
  result.decided = decided.length;
  result.winRatePercent = result.decided ? result.wins / result.decided * 100 : null;
  const grossProfit = returns.filter(r => r > 0).reduce((a, b) => a + b, 0);
  const grossLoss = Math.abs(returns.filter(r => r < 0).reduce((a, b) => a + b, 0));
  result.profitFactor = result.decided && grossLoss > 0 ? grossProfit / grossLoss : null;
  result.netR = returns.reduce((a, b) => a + b, 0);
  result.expectancyR = result.decided ? result.netR / result.decided : null;
  let equity = 0, peak = 0, maxDrawdown = 0;
  for (const value of returns) {
    equity += value;
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, peak - equity);
  }
  result.maxDrawdownR = maxDrawdown;
  return result;
}

/**
 * Chronological, single-pass out-of-sample simulation. Signals are evaluated using
 * candles available at that point only; their outcome is resolved against later,
 * fully closed candles. This is a research aid, not a broker execution simulator.
 */
export function runWalkForwardBacktest(input: {
  symbol: string;
  displayName: string;
  timeframeSeconds: number;
  candles: MarketCandle[];
  trainFraction?: number;
  minimumCandles?: number;
}): WalkForwardBacktestResult {
  const { symbol, displayName, timeframeSeconds, candles } = input;
  const trainFraction = input.trainFraction ?? 0.7;
  const minimumCandles = input.minimumCandles ?? 150;
  const invalid = !symbol || !displayName || !Number.isSafeInteger(timeframeSeconds) || timeframeSeconds <= 0 ||
    !Array.isArray(candles) || candles.some((c, i) =>
      !Number.isSafeInteger(c.epoch) || c.epoch <= 0 || c.epoch % timeframeSeconds !== 0 ||
      ![c.open, c.high, c.low, c.close].every(Number.isFinite) ||
      c.open <= 0 || c.close <= 0 || c.low <= 0 ||
      c.high < Math.max(c.open, c.close, c.low) ||
      c.low > Math.min(c.open, c.close, c.high) ||
      (i > 0 && c.epoch - candles[i - 1].epoch !== timeframeSeconds));
  const byStrategy = Object.fromEntries(STRATEGIES.map(id => [id, emptyMetrics()])) as Record<StrategyId, BacktestMetrics>;
  const base = {
    symbol, timeframeSeconds, totalCandles: Array.isArray(candles) ? candles.length : 0,
    warmupCandles: 0, testStartEpoch: null as number | null, testEndEpoch: null as number | null,
    trades: [] as BacktestTrade[], metrics: emptyMetrics(), byStrategy,
    limitations: [
      "Les résultats dépendent exclusivement de l'historique OHLC fourni et de sa qualité.",
      "Les signaux simultanés ou chevauchants de plusieurs stratégies sont comptés séparément ; ce n'est pas un portefeuille à exposition unique.",
      "Les coûts, spreads, glissements, latence, rejets et contraintes d'exécution Deriv ne sont pas simulés.",
      "Les signaux restent expérimentaux : ce backtest ne constitue ni une validation financière ni une promesse de performance.",
      "Les bougies OHLC ne révèlent pas l'ordre intrabougie lorsque SL et TP sont touchés ensemble ; ces cas sont classés ambigus.",
    ],
  };
  if (invalid || !Number.isFinite(trainFraction) || trainFraction <= 0.1 || trainFraction >= 0.95 ||
      !Number.isSafeInteger(minimumCandles) || minimumCandles < 120 || candles.length < minimumCandles) {
    return { ...base, status: "INSUFFICIENT_DATA" };
  }

  const splitIndex = Math.max(100, Math.floor(candles.length * trainFraction));
  const testStartIndex = Math.max(splitIndex, 100);
  base.warmupCandles = testStartIndex;
  base.testStartEpoch = candles[testStartIndex]?.epoch ?? null;
  base.testEndEpoch = candles.at(-1)!.epoch + timeframeSeconds;
  if (testStartIndex >= candles.length - 2) return { ...base, status: "INSUFFICIENT_DATA" };

  const trades: BacktestTrade[] = [];
  const blockedUntil: Partial<Record<StrategyId, number>> = {};
  const endOfHistory = candles.at(-1)!.epoch + timeframeSeconds;

  for (let i = testStartIndex; i < candles.length - 1; i++) {
    const candle = candles[i];
    const now = candle.epoch + timeframeSeconds;
    const available = candles.slice(0, i + 1);
    const evaluations = evaluateStrategies({
      symbol, displayName, timeframeSeconds, candles: available,
      currentPrice: candle.close, lastTickEpoch: now - 1, receivedAt: now - 1,
    }, now);

    for (const evaluation of evaluations) {
      const candidate = evaluation.candidate;
      if (!candidate || now < (blockedUntil[evaluation.strategyId] ?? 0)) continue;
      const outcome = resolveTradeOutcome(candidate, candles.slice(i + 1), endOfHistory);
      const terminal = outcome.status;
      const resultR = terminal === "TP_HIT" || terminal === "SL_HIT" ? outcome.resultR : null;
      const exitEpoch = terminal === "TP_HIT" || terminal === "SL_HIT" || terminal === "AMBIGUOUS"
        ? outcome.exitEpoch : terminal === "EXPIRED" ? outcome.checkedThrough : null;
      trades.push({
        id: candidate.id, strategyId: candidate.strategyId, direction: candidate.direction,
        entryEpoch: candidate.createdAt, validUntil: candidate.validUntil,
        outcome: terminal, resultR, exitEpoch,
      });
      blockedUntil[evaluation.strategyId] = candidate.validUntil;
    }
  }

  for (const id of STRATEGIES) byStrategy[id] = metricsFor(trades.filter(t => t.strategyId === id));
  return { ...base, status: "COMPLETED", trades, metrics: metricsFor(trades), byStrategy };
}
