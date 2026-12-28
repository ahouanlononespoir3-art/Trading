import type { StrategyEvaluation } from "./types";

export type TimeframeAlignment = {
  market: string;
  strategyId: string;
  label: string;
  direction: "BUY" | "SELL" | "MIXED";
  buyTimeframes: number[];
  sellTimeframes: number[];
  alignedTimeframes: number[];
  state: "aligned" | "conflict" | "single" | "none";
};

/**
 * Summarizes candidate direction agreement across distinct timeframes.
 * Rejected evaluations are deliberately excluded: absence of a setup is not
 * evidence for the opposite direction. Multiple strategies on one timeframe
 * count as one timeframe, never as extra votes.
 */
export function summarizeMultiTimeframeAlignment(
  evaluations: StrategyEvaluation[],
): TimeframeAlignment[] {
  if (!Array.isArray(evaluations)) return [];
  const groups = new Map<string, {
    market: string; strategyId: string; label: string;
    buy: Set<number>; sell: Set<number>;
  }>();
  for (const evaluation of evaluations) {
    const candidate = evaluation?.candidate;
    const timeframe = evaluation?.timeframeSeconds ?? candidate?.timeframeSeconds;
    if (!candidate || !Number.isSafeInteger(timeframe) || timeframe! <= 0 ||
        (candidate.direction !== "BUY" && candidate.direction !== "SELL")) continue;
    const market = candidate.displayName || candidate.symbol;
    if (!market || !candidate.strategyId) continue;
    const key = market + "|" + candidate.strategyId;
    let group = groups.get(key);
    if (!group) {
      group = { market, strategyId: candidate.strategyId, label: evaluation.label, buy: new Set(), sell: new Set() };
      groups.set(key, group);
    }
    (candidate.direction === "BUY" ? group.buy : group.sell).add(timeframe!);
  }
  return [...groups.values()].map(group => {
    const buyTimeframes = [...group.buy].sort((a,b)=>a-b);
    const sellTimeframes = [...group.sell].sort((a,b)=>a-b);
    const alignedTimeframes = [...new Set([...buyTimeframes, ...sellTimeframes])].sort((a,b)=>a-b);
    const conflict = buyTimeframes.length > 0 && sellTimeframes.length > 0;
    const direction: TimeframeAlignment["direction"] = conflict ? "MIXED" : buyTimeframes.length ? "BUY" : "SELL";
    const state: TimeframeAlignment["state"] = conflict ? "conflict" : alignedTimeframes.length >= 2 ? "aligned" : alignedTimeframes.length === 1 ? "single" : "none";
    return {
      market: group.market, strategyId: group.strategyId, label: group.label,
      direction, buyTimeframes, sellTimeframes, alignedTimeframes,
      state,
    };
  }).sort((a,b) =>
    (a.state === "aligned" ? 0 : a.state === "conflict" ? 1 : 2) -
    (b.state === "aligned" ? 0 : b.state === "conflict" ? 1 : 2) ||
    a.market.localeCompare(b.market) || a.strategyId.localeCompare(b.strategyId)
  );
}
