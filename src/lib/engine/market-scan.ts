export type ScanMarket = {
  name: string;
  symbol?: string;
  price?: number;
  epoch?: number;
};

export type ScanTimeframe = {
  label: string;
  seconds: number;
};

export type MarketAnalysisTask = {
  symbol: string;
  displayName: string;
  timeframeSeconds: number;
  timeframeLabel: string;
};

export type MarketScanPlan = {
  tasks: MarketAnalysisTask[];
  eligibleMarkets: number;
  skippedMarkets: number;
  duplicateMarkets: number;
  duplicateTimeframes: number;
};

/** Build deterministic, rate-conscious scan work only from fresh, valid live quotes. */
export function buildMarketScanPlan(
  markets: ScanMarket[],
  timeframes: ScanTimeframe[],
  nowEpoch: number,
  maxTickAgeSeconds = 15,
): MarketScanPlan {
  const empty = (skippedMarkets: number): MarketScanPlan => ({
    tasks: [], eligibleMarkets: 0, skippedMarkets, duplicateMarkets: 0, duplicateTimeframes: 0,
  });
  if (!Array.isArray(markets) || !Array.isArray(timeframes) ||
      !Number.isFinite(nowEpoch) || !Number.isFinite(maxTickAgeSeconds) || maxTickAgeSeconds <= 0) {
    return empty(Array.isArray(markets) ? markets.length : 0);
  }

  const bySymbol = new Map<string, ScanMarket>();
  let duplicateMarkets = 0;
  for (const market of markets) {
    const valid = typeof market?.name === "string" && market.name.trim().length > 0 &&
      typeof market.symbol === "string" && market.symbol.trim().length > 0 &&
      typeof market.price === "number" && Number.isFinite(market.price) && market.price > 0 &&
      typeof market.epoch === "number" && Number.isSafeInteger(market.epoch) && market.epoch > 0 &&
      nowEpoch - market.epoch <= maxTickAgeSeconds && nowEpoch - market.epoch >= -2;
    if (!valid) continue;
    const symbol = market.symbol!.trim();
    const existing = bySymbol.get(symbol);
    if (existing) {
      duplicateMarkets++;
      if ((market.epoch ?? 0) > (existing.epoch ?? 0)) bySymbol.set(symbol, { ...market, symbol });
    } else {
      bySymbol.set(symbol, { ...market, symbol });
    }
  }

  const seenSeconds = new Set<number>();
  const validTimeframes: ScanTimeframe[] = [];
  let duplicateTimeframes = 0;
  for (const timeframe of timeframes) {
    if (typeof timeframe?.label !== "string" || !timeframe.label.trim() ||
        !Number.isSafeInteger(timeframe.seconds) || timeframe.seconds <= 0) continue;
    if (seenSeconds.has(timeframe.seconds)) {
      duplicateTimeframes++;
      continue;
    }
    seenSeconds.add(timeframe.seconds);
    validTimeframes.push(timeframe);
  }

  const eligible = [...bySymbol.values()];
  const tasks = eligible.flatMap((market) => validTimeframes.map((timeframe) => ({
    symbol: market.symbol!,
    displayName: market.name.trim(),
    timeframeSeconds: timeframe.seconds,
    timeframeLabel: timeframe.label.trim(),
  })));
  return {
    tasks,
    eligibleMarkets: eligible.length,
    skippedMarkets: markets.length - eligible.length,
    duplicateMarkets,
    duplicateTimeframes,
  };
}


export type MarketScanHealth = {
  status: "idle" | "degraded";
  failureRatio: number;
  lastError: string | null;
};

/** Keep engine health aligned with the scan's 10% partial-failure threshold. */
export function getMarketScanHealth(tasksFailed: number, tasksTotal: number): MarketScanHealth {
  const total = Number.isSafeInteger(tasksTotal) && tasksTotal > 0 ? tasksTotal : 0;
  const failed = Number.isSafeInteger(tasksFailed) && tasksFailed >= 0
    ? (total > 0 ? Math.min(tasksFailed, total) : tasksFailed)
    : 0;
  const failureRatio = total > 0 ? failed / total : 1;
  const degraded = failureRatio >= 0.1;
  return {
    status: degraded ? "degraded" : "idle",
    failureRatio,
    lastError: degraded
      ? total > 0
        ? failed + " tâches en échec sur " + total
        : "Aucune tâche d'analyse exécutée."
      : null,
  };
}
