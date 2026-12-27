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
};

/** Build deterministic, rate-conscious scan work only from fresh, valid live quotes. */
export function buildMarketScanPlan(
  markets: ScanMarket[],
  timeframes: ScanTimeframe[],
  nowEpoch: number,
  maxTickAgeSeconds = 15,
): MarketScanPlan {
  if (!Number.isFinite(nowEpoch) || !Number.isFinite(maxTickAgeSeconds) || maxTickAgeSeconds <= 0) {
    return { tasks: [], eligibleMarkets: 0, skippedMarkets: markets.length };
  }
  const eligible = markets.filter((market) =>
    typeof market.name === "string" && market.name.length > 0 &&
    typeof market.symbol === "string" && market.symbol.length > 0 &&
    typeof market.price === "number" && Number.isFinite(market.price) && market.price > 0 &&
    typeof market.epoch === "number" && Number.isSafeInteger(market.epoch) && market.epoch > 0 &&
    nowEpoch - market.epoch <= maxTickAgeSeconds && nowEpoch - market.epoch >= -2,
  );
  const validTimeframes = timeframes.filter((timeframe) =>
    typeof timeframe.label === "string" && timeframe.label.length > 0 &&
    Number.isSafeInteger(timeframe.seconds) && timeframe.seconds > 0,
  );
  const tasks = eligible.flatMap((market) => validTimeframes.map((timeframe) => ({
    symbol: market.symbol!,
    displayName: market.name,
    timeframeSeconds: timeframe.seconds,
    timeframeLabel: timeframe.label,
  })));
  return {
    tasks,
    eligibleMarkets: eligible.length,
    skippedMarkets: markets.length - eligible.length,
  };
}
