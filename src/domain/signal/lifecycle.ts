import { isKnownStrategyId } from "../strategy/registry";
import type { TimeframeCode } from "../market-data/types";
import type { LifecycleResult, SignalLifecycleEvent, SignalRecord, SignalSource, SignalStatus } from "./types";

const TIMEFRAME_SECONDS: Record<TimeframeCode, number> = {
  M1: 60, M15: 900, H1: 3_600, H4: 14_400, D1: 86_400,
};

const TERMINAL = new Set<SignalStatus>(["TP_HIT", "SL_HIT", "EXPIRED", "INVALIDATED", "AMBIGUOUS"]);

const TRANSITIONS: Record<SignalStatus, readonly SignalStatus[]> = {
  DETECTED: ["ELIGIBLE", "INVALIDATED"],
  ELIGIBLE: ["TRACKING", "EXPIRED", "INVALIDATED"],
  TRACKING: ["TP_HIT", "SL_HIT", "EXPIRED", "INVALIDATED", "AMBIGUOUS"],
  TP_HIT: [],
  SL_HIT: [],
  EXPIRED: [],
  INVALIDATED: [],
  AMBIGUOUS: [],
};

export function createSignalRecord(input: {
  id: string;
  symbol: string;
  timeframe: TimeframeCode;
  strategyId: string;
  strategyVersion: string;
  source: SignalSource;
  createdAtEpoch: number;
}): LifecycleResult<SignalRecord> {
  if (!input.id.trim() || !input.symbol.trim() || !input.strategyVersion.trim() ||
      !isKnownStrategyId(input.strategyId) ||
      !Object.prototype.hasOwnProperty.call(TIMEFRAME_SECONDS, input.timeframe) ||
      !Number.isSafeInteger(input.createdAtEpoch) || input.createdAtEpoch <= 0 ||
      input.createdAtEpoch % TIMEFRAME_SECONDS[input.timeframe] !== 0 ||
      !["LIVE_ANALYSIS", "SCHEDULED_SCAN", "MANUAL_RESEARCH"].includes(input.source)) {
    return { ok: false, error: "Les métadonnées du signal sont invalides ou non alignées." };
  }
  const event: SignalLifecycleEvent = { from: null, to: "DETECTED", atEpoch: input.createdAtEpoch };
  return {
    ok: true,
    value: {
      ...input,
      strategyId: input.strategyId,
      status: "DETECTED",
      updatedAtEpoch: input.createdAtEpoch,
      events: [event],
    },
  };
}

/** Apply a legal, monotonic state transition; terminal states are immutable. */
export function transitionSignal(
  record: SignalRecord,
  nextStatus: SignalStatus,
  atEpoch: number,
  reason?: string,
): LifecycleResult<SignalRecord> {
  if (!Number.isSafeInteger(atEpoch) || atEpoch < record.updatedAtEpoch) {
    return { ok: false, error: "L'horodatage de transition doit être entier et non décroissant." };
  }
  if (TERMINAL.has(record.status)) {
    return { ok: false, error: "Un état terminal ne peut pas être modifié." };
  }
  if (!TRANSITIONS[record.status].includes(nextStatus)) {
    return { ok: false, error: `Transition interdite : ${record.status} → ${nextStatus}.` };
  }
  if ((nextStatus === "INVALIDATED" || nextStatus === "AMBIGUOUS") && !reason?.trim()) {
    return { ok: false, error: "Un motif est obligatoire pour invalider ou déclarer un résultat ambigu." };
  }
  const event: SignalLifecycleEvent = {
    from: record.status,
    to: nextStatus,
    atEpoch,
    ...(reason?.trim() ? { reason: reason.trim() } : {}),
  };
  return {
    ok: true,
    value: {
      ...record,
      status: nextStatus,
      updatedAtEpoch: atEpoch,
      events: [...record.events, event],
    },
  };
}
