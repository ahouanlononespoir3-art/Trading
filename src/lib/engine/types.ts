export type Direction = "BUY" | "SELL";
export type MarketCandle = { epoch: number; open: number; high: number; low: number; close: number };
export type MarketSnapshot = {
  symbol: string;
  displayName: string;
  timeframeSeconds: number;
  candles: MarketCandle[];
  currentPrice: number;
  lastTickEpoch: number;
  receivedAt: number;
};
export type StrategyId =
  | "ema-pullback"
  | "rsi-reversal"
  | "bollinger-reentry"
  | "donchian-breakout"
  | "momentum-expansion";
export type CandidateSignal = {
  id: string;
  symbol: string;
  displayName: string;
  strategyId: StrategyId;
  direction: Direction;
  entry: number;
  stopLoss: number;
  takeProfits: [number, number, number];
  riskDistance: number;
  createdAt: number;
  validUntil: number;
  timeframeSeconds: number;
  rationale: string[];
  status: "CANDIDATE_ONLY";
  validation: "NOT_BACKTESTED";
};
export type StrategyEvaluation = {
  strategyId: StrategyId;
  label: string;
  candidate: CandidateSignal | null;
  reason: string;
};
export type AgentValidation = {
  strategyId: StrategyId;
  symbol: string;
  regime: string;
  outOfSampleTrades: number;
  profitFactor: number;
  expectancyR: number;
  maxDrawdownR: number;
  validatedAt: number;
  validationWindowDays: number;
};
export type CollectiveCandidate = {
  symbol: string;
  direction: Direction;
  contributors: Array<{ strategyId: StrategyId; weight: number }>;
  entry: number;
  stopLoss: number;
  takeProfits: [number, number, number];
  createdAt: number;
  status: "CANDIDATE_ONLY";
  note: string;
};
