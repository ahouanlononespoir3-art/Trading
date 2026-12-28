import type { CandidateSignal } from "./types";

export type PortfolioRiskAllocation = {
  candidateId: string;
  symbol: string;
  direction: "BUY" | "SELL";
  strategyId: CandidateSignal["strategyId"];
  riskBudget: number;
  riskPercent: number;
};
export type PortfolioRiskPlan = {
  status: "READY" | "INVALID_INPUT" | "NO_CANDIDATES";
  equity: number;
  perTradeRiskPercent: number;
  maxPortfolioRiskPercent: number;
  totalRiskBudget: number;
  totalRiskPercent: number;
  remainingRiskBudget: number;
  allocations: PortfolioRiskAllocation[];
  excluded: Array<{ candidateId: string; reason: string }>;
  limitations: string[];
};

/**
 * Allocates a capped theoretical loss budget across distinct market candidates.
 * This does not calculate contract quantity: contract multipliers, tick value,
 * minimum size and execution costs must be supplied by a broker-specific adapter.
 */
export function buildPortfolioRiskPlan(input: {
  equity: number;
  perTradeRiskPercent: number;
  maxPortfolioRiskPercent: number;
  candidates: CandidateSignal[];
}): PortfolioRiskPlan {
  const { equity, perTradeRiskPercent, maxPortfolioRiskPercent, candidates } = input;
  const base = {
    equity, perTradeRiskPercent, maxPortfolioRiskPercent,
    totalRiskBudget: 0, totalRiskPercent: 0, remainingRiskBudget: 0,
    allocations: [] as PortfolioRiskAllocation[],
    excluded: [] as Array<{ candidateId: string; reason: string }>,
    limitations: [
      "Le budget représente une perte théorique au stop, pas une perte maximale garantie.",
      "Aucune quantité de contrat n'est calculée : valeur du tick, multiplicateur, taille minimale et devise du compte sont propres à chaque contrat.",
      "Les gaps, le slippage, les commissions, le spread et les corrélations ne sont pas modélisés.",
      "Les candidats d'un même symbole sont dédupliqués pour éviter de compter plusieurs fois une exposition directionnelle proche.",
      "Ce plan est un outil de recherche, pas une instruction d'investissement ni un ordre."
    ],
  };
  if (!Number.isFinite(equity) || equity <= 0 ||
      !Number.isFinite(perTradeRiskPercent) || perTradeRiskPercent <= 0 || perTradeRiskPercent > 5 ||
      !Number.isFinite(maxPortfolioRiskPercent) || maxPortfolioRiskPercent <= 0 ||
      maxPortfolioRiskPercent > 20 || perTradeRiskPercent > maxPortfolioRiskPercent ||
      !Array.isArray(candidates)) {
    return { ...base, status: "INVALID_INPUT" };
  }

  const unique: CandidateSignal[] = [];
  const seenSymbols = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "object" || !candidate.id ||
        !candidate.symbol || !["BUY", "SELL"].includes(candidate.direction) ||
        !Number.isFinite(candidate.entry) || !Number.isFinite(candidate.stopLoss) ||
        !Number.isFinite(candidate.riskDistance) || candidate.entry <= 0 ||
        candidate.stopLoss <= 0 || candidate.riskDistance <= 0 ||
        Math.abs(Math.abs(candidate.entry - candidate.stopLoss) - candidate.riskDistance) >
          Math.max(1e-8, candidate.riskDistance * 1e-5)) {
      base.excluded.push({ candidateId: candidate?.id ?? "unknown", reason: "Niveaux de risque invalides." });
      continue;
    }
    if (seenSymbols.has(candidate.symbol)) {
      base.excluded.push({ candidateId: candidate.id, reason: "Un candidat de ce symbole est déjà retenu dans ce budget." });
      continue;
    }
    seenSymbols.add(candidate.symbol);
    unique.push(candidate);
  }
  if (!unique.length) return { ...base, status: "NO_CANDIDATES" };

  const requestedBudget = equity * perTradeRiskPercent / 100;
  const capBudget = equity * maxPortfolioRiskPercent / 100;
  const allocationPerCandidate = Math.min(requestedBudget, capBudget / unique.length);
  const allocations = unique.map(candidate => ({
    candidateId: candidate.id,
    symbol: candidate.symbol,
    direction: candidate.direction,
    strategyId: candidate.strategyId,
    riskBudget: allocationPerCandidate,
    riskPercent: allocationPerCandidate / equity * 100,
  }));
  const totalRiskBudget = allocations.reduce((sum, item) => sum + item.riskBudget, 0);
  return {
    ...base, status: "READY", allocations, totalRiskBudget,
    totalRiskPercent: totalRiskBudget / equity * 100,
    remainingRiskBudget: Math.max(0, capBudget - totalRiskBudget),
  };
}
