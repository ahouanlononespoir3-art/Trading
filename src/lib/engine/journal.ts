import type { CandidateSignal } from "./types";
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
  return entries.map(entry => {
    if (entry.id !== id || entry.status !== "OPEN") return entry;
    if (!Number.isFinite(updatedAt) || updatedAt < entry.updatedAt) return entry;
    return { ...entry, status: outcome.status, outcome, updatedAt };
  });
}

export function summarizeJournal(entries: JournalEntry[]): JournalStats {
  const wins = entries.filter(e => e.status === "TP_HIT");
  const losses = entries.filter(e => e.status === "SL_HIT");
  const decided = wins.length + losses.length;
  const netR = [...wins, ...losses].reduce((sum, entry) =>\n    entry.outcome.status === "TP_HIT" || entry.outcome.status === "SL_HIT" ? sum + entry.outcome.resultR : sum, 0);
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

/** Parses persisted JSON defensively; malformed storage is treated as empty. */
export function parseJournal(raw: string | null): JournalEntry[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((entry): entry is JournalEntry =>
      !!entry && typeof entry === "object" &&
      typeof entry.id === "string" &&
      !!entry.candidate && typeof entry.candidate === "object" &&
      entry.candidate.id === entry.id &&
      ["OPEN", "TP_HIT", "SL_HIT", "EXPIRED", "AMBIGUOUS"].includes(entry.status) &&
      Number.isFinite(entry.createdAt) && Number.isFinite(entry.updatedAt) &&
      !!entry.outcome && typeof entry.outcome === "object" &&
      entry.outcome.status === entry.status
    ).slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}
