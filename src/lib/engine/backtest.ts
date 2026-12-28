import { evaluateStrategies } from "./strategies";
import { resolveTradeOutcome } from "./trade-outcome";
import type { MarketCandle, StrategyId } from "./types";

export type BacktestCostsR = {
  /** Full round-trip spread cost, expressed in units of the initial risk (R). */
  spreadR: number;
  /** Adverse slippage per side, expressed in R. */
  slippageRPerSide: number;
  /** Commission per side, converted to R using the initial risk. */
  commissionRPerSide: number;
};

export type BacktestTrade = {
  id: string;
  strategyId: StrategyId;
  direction: "BUY" | "SELL";
  entryEpoch: number;
  validUntil: number;
  outcome: "TP_HIT" | "SL_HIT" | "EXPIRED" | "AMBIGUOUS" | "OPEN";
  grossResultR: number | null;
  costR: number;
  resultR: number | null;
  exitEpoch: number | null;
};

export type BacktestMetrics = {
  candidates: number;
  decided: number;
  wins: number;
  losses: number;
  tpHits: number;
  slHits: number;
  expired: number;
  ambiguous: number;
  open: number;
  winRatePercent: number | null;
  winRateCi95Low: number | null;
  winRateCi95High: number | null;
  profitFactor: number | null;
  expectancyR: number | null;
  grossNetR: number;
  costsR: number;
  netR: number;
  maxDrawdownR: number;
};

export type WalkForwardFold = {
  index: number;
  warmupCandles: number;
  testCandles: number;
  testStartEpoch: number;
  testEndEpoch: number;
  metrics: BacktestMetrics;
};

export type WalkForwardBacktestResult = {
  status: "INSUFFICIENT_DATA" | "COMPLETED";
  symbol: string;
  timeframeSeconds: number;
  totalCandles: number;
  warmupCandles: number;
  testStartEpoch: number | null;
  testEndEpoch: number | null;
  foldCount: number;
  folds: WalkForwardFold[];
  costModel: BacktestCostsR;
  totalCostsR: number;
  trades: BacktestTrade[];
  metrics: BacktestMetrics;
  byStrategy: Record<StrategyId, BacktestMetrics>;
  limitations: string[];
};

const STRATEGIES: StrategyId[] = [
  "ema-pullback", "rsi-reversal", "bollinger-reentry", "donchian-breakout", "momentum-expansion",
];

const ZERO_COSTS: BacktestCostsR = { spreadR: 0, slippageRPerSide: 0, commissionRPerSide: 0 };

function emptyMetrics(): BacktestMetrics {
  return {
    candidates: 0, decided: 0, wins: 0, losses: 0, tpHits: 0, slHits: 0, expired: 0, ambiguous: 0, open: 0,
    winRatePercent: null, winRateCi95Low: null, winRateCi95High: null, profitFactor: null, expectancyR: null,
    grossNetR: 0, costsR: 0, netR: 0, maxDrawdownR: 0,
  };
}

function metricsFor(trades: BacktestTrade[]): BacktestMetrics {
  const result = emptyMetrics();
  result.candidates = trades.length;
  const decided = trades
    .filter(t => (t.outcome === "TP_HIT" || t.outcome === "SL_HIT") && t.resultR !== null)
    .sort((a, b) => (a.exitEpoch ?? a.entryEpoch) - (b.exitEpoch ?? b.entryEpoch) || a.entryEpoch - b.entryEpoch);
  const returns = decided.map(t => t.resultR!);
  result.wins = returns.filter(r => r > 0).length;
  result.losses = returns.filter(r => r <= 0).length;
  result.tpHits = trades.filter(t => t.outcome === "TP_HIT").length;
  result.slHits = trades.filter(t => t.outcome === "SL_HIT").length;
  result.expired = trades.filter(t => t.outcome === "EXPIRED").length;
  result.ambiguous = trades.filter(t => t.outcome === "AMBIGUOUS").length;
  result.open = trades.filter(t => t.outcome === "OPEN").length;
  result.decided = decided.length;
  result.winRatePercent = result.decided ? result.wins / result.decided * 100 : null;
  if (result.decided) {
    const n = result.decided, p = result.wins / n, z = 1.96, z2 = z * z;
    const denominator = 1 + z2 / n;
    const center = (p + z2 / (2 * n)) / denominator;
    const margin = z * Math.sqrt((p * (1 - p) / n) + (z2 / (4 * n * n))) / denominator;
    result.winRateCi95Low = Math.max(0, center - margin) * 100;
    result.winRateCi95High = Math.min(1, center + margin) * 100;
  }
  const grossReturns = decided.map(t => t.grossResultR ?? 0);
  const netProfit = returns.filter(r => r > 0).reduce((a, b) => a + b, 0);
  const netLoss = Math.abs(returns.filter(r => r < 0).reduce((a, b) => a + b, 0));
  result.profitFactor = result.decided && netLoss > 0 ? netProfit / netLoss : null;
  result.grossNetR = grossReturns.reduce((a, b) => a + b, 0);
  result.costsR = decided.reduce((sum, trade) => sum + trade.costR, 0);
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
 * Expanding-history, repeated out-of-sample evaluation of fixed strategy rules.
 * Each test fold is disjoint; indicators only see candles available at that signal.
 * This does not fit or optimize strategy parameters and is not an execution simulator.
 */
export function runWalkForwardBacktest(input: {
  symbol: string;
  displayName: string;
  timeframeSeconds: number;
  candles: MarketCandle[];
  /** Fraction reserved as initial indicator warm-up; no parameter fitting occurs. */
  warmupFraction?: number;
  /** Backward-compatible alias for warmupFraction. */
  trainFraction?: number;
  foldCount?: number;
  minimumCandles?: number;
  costs?: Partial<BacktestCostsR>;
}): WalkForwardBacktestResult {
  const { symbol, displayName, timeframeSeconds, candles } = input;
  const warmupFraction = input.warmupFraction ?? input.trainFraction ?? 0.5;
  const requestedFolds = input.foldCount ?? 5;
  const minimumCandles = input.minimumCandles ?? 150;
  const costs: BacktestCostsR = { ...ZERO_COSTS, ...input.costs };
  const costValues = [costs.spreadR, costs.slippageRPerSide, costs.commissionRPerSide];
  const invalid = !symbol || !displayName || !Number.isSafeInteger(timeframeSeconds) || timeframeSeconds <= 0 ||
    !Array.isArray(candles) || candles.some((c, i) =>
      !c || typeof c !== "object" || !Number.isSafeInteger(c.epoch) || c.epoch <= 0 || c.epoch % timeframeSeconds !== 0 ||
      ![c.open, c.high, c.low, c.close].every(Number.isFinite) ||
      c.open <= 0 || c.close <= 0 || c.low <= 0 ||
      c.high < Math.max(c.open, c.close, c.low) ||
      c.low > Math.min(c.open, c.close, c.high) ||
      (i > 0 && c.epoch - candles[i - 1].epoch !== timeframeSeconds));
  const byStrategy = Object.fromEntries(STRATEGIES.map(id => [id, emptyMetrics()])) as Record<StrategyId, BacktestMetrics>;
  const base = {
    symbol, timeframeSeconds, totalCandles: Array.isArray(candles) ? candles.length : 0,
    warmupCandles: 0, testStartEpoch: null as number | null, testEndEpoch: null as number | null,
    foldCount: 0, folds: [] as WalkForwardFold[], costModel: costs, totalCostsR: 0,
    trades: [] as BacktestTrade[], metrics: emptyMetrics(), byStrategy,
    limitations: [
      "Validation walk-forward répétée avec fenêtres de test chronologiques disjointes et historique croissant ; les règles sont fixes, aucun paramètre n'est entraîné ou optimisé.",
      "Les coûts sont exprimés en équivalent R : spread aller-retour, glissement par côté et commission par côté. Les valeurs doivent être renseignées à partir des conditions réelles ; zéro signifie coût non simulé.",
      "Chaque fenêtre censure les résultats à sa propre borne : une position non résolue à la fin de la fenêtre reste ouverte et est exclue des statistiques décidées, même si elle serait résolue dans la fenêtre suivante.",
      "Les signaux simultanés ou chevauchants de plusieurs stratégies sont comptés séparément ; ce n'est pas un portefeuille à exposition unique.",
      "L’intervalle de Wilson à 95 % est descriptif et suppose des observations indépendantes ; les signaux corrélés ou chevauchants peuvent rendre cet intervalle trop optimiste.",
      "Le résultat reste fondé sur OHLC et ne simule pas la latence, les rejets, les interruptions de flux ni la qualité réelle des exécutions Deriv.",
      "Les bougies OHLC ne révèlent pas l'ordre intrabougie lorsque SL et TP sont touchés ensemble ; ces cas sont classés ambigus.",
      "Les expirations, résultats ambigus et positions encore ouvertes sont exclus des métriques TP/SL décidées.",
      "Ce test exploratoire ne constitue ni une validation financière ni une promesse de performance.",
    ],
  };
  if (invalid || !Number.isFinite(warmupFraction) || warmupFraction <= 0.1 || warmupFraction >= 0.9 ||
      !Number.isSafeInteger(requestedFolds) || requestedFolds < 2 || requestedFolds > 20 ||
      !Number.isSafeInteger(minimumCandles) || minimumCandles < 120 || candles.length < minimumCandles ||
      costValues.some(value => !Number.isFinite(value) || value < 0)) {
    return { ...base, status: "INSUFFICIENT_DATA" };
  }

  const warmupEndIndex = Math.max(100, Math.floor(candles.length * warmupFraction));
  const testCandlesCount = candles.length - warmupEndIndex;
  if (testCandlesCount < requestedFolds || warmupEndIndex >= candles.length - 2) {
    return { ...base, status: "INSUFFICIENT_DATA" };
  }
  const endOfHistory = candles.at(-1)!.epoch + timeframeSeconds;
  base.warmupCandles = warmupEndIndex;
  base.testStartEpoch = candles[warmupEndIndex].epoch;
  base.testEndEpoch = endOfHistory;

  const trades: BacktestTrade[] = [];
  const folds: WalkForwardFold[] = [];
  const blockedUntil: Partial<Record<StrategyId, number>> = {};
  const totalRoundTripCostR = costs.spreadR + 2 * costs.slippageRPerSide + 2 * costs.commissionRPerSide;

  for (let foldIndex = 0; foldIndex < requestedFolds; foldIndex++) {
    // Integer partitioning preserves exactly the requested number of non-empty
    // folds, even when the out-of-sample candle count is not divisible by it.
    const foldStart = warmupEndIndex + Math.floor(foldIndex * testCandlesCount / requestedFolds);
    const foldEnd = warmupEndIndex + Math.floor((foldIndex + 1) * testCandlesCount / requestedFolds);
    const foldEndEpoch = candles[foldEnd - 1].epoch + timeframeSeconds;
    const foldTrades: BacktestTrade[] = [];
    for (let i = foldStart; i < foldEnd; i++) {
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
        // Keep each out-of-sample fold self-contained: a trade may only use
        // candles that close before this fold ends. Otherwise a later fold's
        // price action would retroactively decide an earlier fold's result.
        const outcome = resolveTradeOutcome(candidate, candles.slice(i + 1, foldEnd), foldEndEpoch);
        const terminal = outcome.status;
        const grossResultR = terminal === "TP_HIT" || terminal === "SL_HIT" ? outcome.resultR : null;
        const costR = grossResultR === null ? 0 : totalRoundTripCostR;
        const resultR = grossResultR === null ? null : grossResultR - costR;
        const exitEpoch = terminal === "TP_HIT" || terminal === "SL_HIT" || terminal === "AMBIGUOUS"
          ? outcome.exitEpoch : terminal === "EXPIRED" ? outcome.checkedThrough : null;
        const trade: BacktestTrade = {
          id: candidate.id, strategyId: candidate.strategyId, direction: candidate.direction,
          entryEpoch: candidate.createdAt, validUntil: candidate.validUntil, outcome: terminal,
          grossResultR, costR, resultR, exitEpoch,
        };
        trades.push(trade);
        foldTrades.push(trade);
        blockedUntil[evaluation.strategyId] = candidate.validUntil;
      }
    }
    folds.push({
      index: foldIndex + 1,
      warmupCandles: foldStart,
      testCandles: foldEnd - foldStart,
      testStartEpoch: candles[foldStart].epoch,
      testEndEpoch: candles[foldEnd - 1].epoch + timeframeSeconds,
      metrics: metricsFor(foldTrades),
    });
  }

  for (const id of STRATEGIES) byStrategy[id] = metricsFor(trades.filter(t => t.strategyId === id));
  const metrics = metricsFor(trades);
  return {
    ...base, status: "COMPLETED", folds, foldCount: folds.length,
    totalCostsR: metrics.costsR, trades, metrics, byStrategy,
  };
}
