import type { StrategyId } from "../strategy/types";
import type { TimeframeCode } from "../market-data/types";

export type SignalStatus =
  | "DETECTED"
  | "ELIGIBLE"
  | "TRACKING"
  | "TP_HIT"
  | "SL_HIT"
  | "EXPIRED"
  | "INVALIDATED"
  | "AMBIGUOUS";

export type SignalSource = "LIVE_ANALYSIS" | "SCHEDULED_SCAN" | "MANUAL_RESEARCH";

export type SignalLifecycleEvent = {
  from: SignalStatus | null;
  to: SignalStatus;
  atEpoch: number;
  reason?: string;
};

export type SignalRecord = {
  id: string;
  symbol: string;
  timeframe: TimeframeCode;
  strategyId: StrategyId;
  strategyVersion: string;
  source: SignalSource;
  status: SignalStatus;
  createdAtEpoch: number;
  updatedAtEpoch: number;
  events: SignalLifecycleEvent[];
};

export type LifecycleResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };
