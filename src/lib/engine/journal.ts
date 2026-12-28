import type { CandidateSignal, StrategyId } from "./types";
import type { TradeOutcome } from "./trade-outcome";

export type JournalStatus = TradeOutcome["status"];
export type JournalEntry = {
  id: string;
  candidate: CandidateSignal;
  status: JournalStatus;
  createdAt: number;
  updatedAt: number;
  outcome: TradeOutcome;
};
export type JournalStats = {
  total: number;
  open: number;
  wins: number;
  losses: number;
  expired: number;
  ambiguous: number;
  decided: number;
  winRatePercent: number | null;
  netR: number;
  averageR: number | null;
};

const MAX_ENTRIES = 1000;
const STRATEGIES = new Set<StrategyId>([
  "ema-pullback", "rsi-reversal", "bollinger-reentry", "donchian-breakout", "momentum-expansion",
]);
const STATUSES = new Set<JournalStatus>(["OPEN", "TP_HIT", "SL_HIT", "EXPIRED", "AMBIGUOUS"]);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;

function isCandidate(value: unknown): value is CandidateSignal {
  if (!value || typeof value !== "object") return false;
  const c = value as Record<string, unknown>;
  return typeof c.id === "string" && c.id.length > 0 &&
    typeof c.symbol === "string" && c.symbol.length > 0 &&
    typeof c.displayName === "string" && c.displayName.length > 0 &&
    STRATEGIES.has(c.strategyId as StrategyId) &&
    (c.direction === "BUY" || c.direction === "SELL") &&
    positive(c.entry) && positive(c.stopLoss) && positive(c.takeProfit) &&
    positive(c.riskDistance) && Number.isSafeInteger(c.createdAt) &&
    Number.isSafeInteger(c.validUntil) && (c.validUntil as number) > (c.createdAt as number) &&
    Number.isSafeInteger(c.timeframeSeconds) && (c.timeframeSeconds as number) > 0 &&
    Array.isArray(c.rationale) && c.rationale.every(item => typeof item === "string") &&
    c.status === "CANDIDATE_ONLY" && c.validation === "NOT_BACKTESTED" &&
    (c.direction === "BUY"
      ? (c.stopLoss as number) < (c.entry as number) && (c.entry as number) < (c.takeProfit as number)
      : (c.takeProfit as number) < (c.entry as number) && (c.entry as number) < (c.stopLoss as number));
}

function isOutcome(value: unknown, status: JournalStatus): value is TradeOutcome {
  if (!value || typeof value !== "object") return false;
  const o = value as Record<string, unknown>;
  if (o.status !== status) return false;
  switch (status) {
    case "OPEN":
      return Number.isSafeInteger(o.checkedThrough) &&
        (o.note === undefined || typeof o.note === "string");
    case "EXPIRED":
      return Number.isSafeInteger(o.checkedThrough);
    case "TP_HIT":
    case "SL_HIT":
      return positive(o.exitPrice) && Number.isSafeInteger(o.exitEpoch) && finite(o.resultR);
    case "AMBIGUOUS":
      return Number.isSafeInteger(o.exitEpoch) && typeof o.reason === "string" && o.reason.length > 0;
  }
}

/** Adds a candidate exactly once. Repeated refreshes cannot inflate the journal. */
export function recordCandidate(entries: JournalEntry[], candidate: CandidateSignal): JournalEntry[] {
  if (entries.some(entry => entry.id === candidate.id)) return entries;
  const outcome: TradeOutcome = { status: "OPEN", checkedThrough: candidate.createdAt };
  const next: JournalEntry = {
    id: candidate.id,
    candidate,
    status: "OPEN",
    createdAt: candidate.createdAt,
    updatedAt: candidate.createdAt,
    outcome,
  };
  return [next, ...entries].slice(0, MAX_ENTRIES);
}

/** Only a matching signal can be updated; terminal outcomes are immutable. */
export function updateJournalOutcome(
  entries: JournalEntry[],
  id: string,
  outcome: TradeOutcome,
  updatedAt: number,
): JournalEntry[] {
  if (!STATUSES.has(outcome.status) || !isOutcome(outcome, outcome.status)) return entries;
  return entries.map(entry => {
    if (entry.id !== id || entry.status !== "OPEN") return entry;
    if (!Number.isSafeInteger(updatedAt) || updatedAt < entry.updatedAt) return entry;
    return { ...entry, status: outcome.status, outcome, updatedAt };
  });
}

export function summarizeJournal(entries: JournalEntry[]): JournalStats {
  const wins = entries.filter(e => e.status === "TP_HIT");
  const losses = entries.filter(e => e.status === "SL_HIT");
  const decided = wins.length + losses.length;
  const netR = [...wins, ...losses].reduce((sum, entry) =>
    entry.outcome.status === "TP_HIT" || entry.outcome.status === "SL_HIT" ? sum + entry.outcome.resultR : sum, 0);
  return {
    total: entries.length,
    open: entries.filter(e => e.status === "OPEN").length,
    wins: wins.length,
    losses: losses.length,
    expired: entries.filter(e => e.status === "EXPIRED").length,
    ambiguous: entries.filter(e => e.status === "AMBIGUOUS").length,
    decided,
    winRatePercent: decided ? wins.length / decided * 100 : null,
    netR,
    averageR: decided ? netR / decided : null,
  };
}

/** Parses persisted JSON defensively; malformed or inconsistent records are ignored. */
export function parseJournal(raw: string | null): JournalEntry[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    const valid: JournalEntry[] = [];
    for (const item of value) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      if (typeof entry.id !== "string" || seen.has(entry.id) || !isCandidate(entry.candidate) ||
          entry.candidate.id !== entry.id || !STATUSES.has(entry.status as JournalStatus) ||
          !Number.isSafeInteger(entry.createdAt) || !Number.isSafeInteger(entry.updatedAt) ||
          (entry.updatedAt as number) < (entry.createdAt as number) ||
          entry.createdAt !== entry.candidate.createdAt ||
          !isOutcome(entry.outcome, entry.status as JournalStatus)) continue;
      seen.add(entry.id);
      valid.push(item as JournalEntry);
      if (valid.length >= MAX_ENTRIES) break;
    }
    return valid;
  } catch {
    return [];
  }
}
