export const STRATEGY_IDS = [
  "ema-pullback",
  "rsi-reversal",
  "bollinger-reentry",
  "donchian-breakout",
  "momentum-expansion",
] as const;

export type StrategyId = (typeof STRATEGY_IDS)[number];
export type StrategyMaturity = "DRAFT" | "RESEARCH" | "FORWARD" | "PAPER_VALIDATED" | "RETIRED";
export type StrategyEvidenceStatus = "NOT_TESTED" | "TECHNICALLY_TESTED" | "FORWARD_TRACKING" | "INDEPENDENTLY_VALIDATED";
