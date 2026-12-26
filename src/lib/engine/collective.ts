import type { AgentValidation, CandidateSignal, CollectiveCandidate, StrategyEvaluation } from "./types";

const MIN_OUT_OF_SAMPLE_TRADES = 50;
const MIN_INDEPENDENT_AGENTS = 2;
const MIN_PROFIT_FACTOR = 1.1;
const MIN_EXPECTANCY_R = 0.05;
const MAX_DRAWDOWN_R = 30;
const MAX_VALIDATION_AGE_DAYS = 90;

function isUsableCandidate(candidate: CandidateSignal, now: number): boolean {
  const levels = [candidate.entry, candidate.stopLoss, ...candidate.takeProfits, candidate.riskDistance];
  if (!candidate.symbol || !candidate.strategyId || !levels.every(Number.isFinite) ||
      candidate.entry <= 0 || candidate.riskDistance <= 0 ||
      !Number.isFinite(candidate.timeframeSeconds) || candidate.timeframeSeconds <= 0) return false;
  if (!Number.isFinite(candidate.createdAt) || !Number.isFinite(candidate.validUntil)) return false;
  if (candidate.createdAt > now || candidate.validUntil <= now || candidate.validUntil <= candidate.createdAt) return false;
  const actualRisk = Math.abs(candidate.entry - candidate.stopLoss);
  if (Math.abs(actualRisk - candidate.riskDistance) > Math.max(candidate.riskDistance * 0.02, 1e-9)) return false;
  if (candidate.direction === "BUY") {
    return candidate.stopLoss < candidate.entry &&
      candidate.takeProfits[0] > candidate.entry &&
      candidate.takeProfits[1] > candidate.takeProfits[0] &&
      candidate.takeProfits[2] > candidate.takeProfits[1];
  }
  return candidate.stopLoss > candidate.entry &&
    candidate.takeProfits[0] < candidate.entry &&
    candidate.takeProfits[1] < candidate.takeProfits[0] &&
    candidate.takeProfits[2] < candidate.takeProfits[1];
}

function isUsableValidation(metric: AgentValidation, candidate: CandidateSignal, now: number): boolean {
  return metric.strategyId === candidate.strategyId &&
    metric.symbol === candidate.symbol &&
    Number.isFinite(metric.outOfSampleTrades) &&
    metric.outOfSampleTrades >= MIN_OUT_OF_SAMPLE_TRADES &&
    Number.isFinite(metric.profitFactor) &&
    metric.profitFactor >= MIN_PROFIT_FACTOR &&
    Number.isFinite(metric.expectancyR) &&
    metric.expectancyR > MIN_EXPECTANCY_R &&
    Number.isFinite(metric.maxDrawdownR) &&
    metric.maxDrawdownR >= 0 &&
    metric.maxDrawdownR <= MAX_DRAWDOWN_R &&
    Number.isFinite(metric.validationWindowDays) &&
    metric.validationWindowDays >= 7 &&
    Number.isFinite(metric.validatedAt) &&
    now - metric.validatedAt <= MAX_VALIDATION_AGE_DAYS * 86400 &&
    metric.validatedAt <= now;
}

export function buildCollectiveCandidate(
  evaluations: StrategyEvaluation[],
  validations: AgentValidation[],
  now = Math.floor(Date.now() / 1000),
): CollectiveCandidate | null {
  const bySymbol = new Map<string, CandidateSignal[]>();
  for (const evaluation of evaluations) {
    const candidate = evaluation.candidate;
    if (!candidate || !isUsableCandidate(candidate, now)) continue;
    const group = bySymbol.get(candidate.symbol) ?? [];
    // One vote per strategy and symbol; repeated evaluations cannot amplify an agent.
    if (!group.some(existing => existing.strategyId === candidate.strategyId)) group.push(candidate);
    bySymbol.set(candidate.symbol, group);
  }

  const possible: Array<{ result: CollectiveCandidate; strength: number }> = [];
  for (const [symbol, candidates] of bySymbol) {
    const eligible = candidates.flatMap(candidate => {
      const metric = validations
        .filter(v => isUsableValidation(v, candidate, now))
        .sort((a, b) => b.validatedAt - a.validatedAt)[0];
      if (!metric) return [];
      // Conservative weight: reward expectancy and PF, cap each agent's influence.
      const weight = Math.min(3, Math.max(0, metric.expectancyR) * Math.min(metric.profitFactor, 2));
      return weight > 0 ? [{ candidate, weight }] : [];
    });
    if (!eligible.length) continue;

    const buy = eligible.filter(x => x.candidate.direction === "BUY").reduce((s, x) => s + x.weight, 0);
    const sell = eligible.filter(x => x.candidate.direction === "SELL").reduce((s, x) => s + x.weight, 0);
    const total = buy + sell;
    if (total <= 0 || Math.max(buy, sell) / total < 0.75) continue;

    const direction = buy > sell ? "BUY" : "SELL";
    const aligned = eligible.filter(x => x.candidate.direction === direction);
    const independentStrategies = new Set(aligned.map(x => x.candidate.strategyId));
    if (independentStrategies.size < MIN_INDEPENDENT_AGENTS) continue;

    const weightTotal = aligned.reduce((s, x) => s + x.weight, 0);
    const avg = (pick: (c: CandidateSignal) => number) =>
      aligned.reduce((s, x) => s + pick(x.candidate) * x.weight, 0) / weightTotal;
    const first = aligned[0].candidate;
    const result: CollectiveCandidate = {
      symbol,
      direction,
      contributors: aligned.map(x => ({
        strategyId: x.candidate.strategyId,
        weight: Number((x.weight / weightTotal).toFixed(4)),
      })),
      entry: avg(c => c.entry),
      stopLoss: avg(c => c.stopLoss),
      takeProfits: [
        avg(c => c.takeProfits[0]),
        avg(c => c.takeProfits[1]),
        avg(c => c.takeProfits[2]),
      ],
      createdAt: Math.max(...aligned.map(x => x.candidate.createdAt)),
      status: "CANDIDATE_ONLY",
      note: "Convergence pondérée d'au moins deux stratégies indépendantes, pour le même indice, disposant de résultats hors échantillon récents et suffisamment échantillonnés. Ce candidat n'est pas un signal publiable tant que le protocole de validation complet n'est pas terminé.",
    };
    possible.push({ result, strength: weightTotal });
  }

  // The function returns one candidate: select the strongest eligible symbol group.
  possible.sort((a, b) => b.strength - a.strength);
  return possible[0]?.result ?? null;
}
