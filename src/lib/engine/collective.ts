import type { AgentValidation, CandidateSignal, CollectiveCandidate, StrategyEvaluation } from "./types";

const MIN_OUT_OF_SAMPLE_TRADES = 50;
const MIN_PROFIT_FACTOR = 1.1;
const MIN_EXPECTANCY_R = 0.05;
const MAX_DRAWDOWN_R = 30;
const MAX_VALIDATION_AGE_DAYS = 90;

export function buildCollectiveCandidate(
  evaluations: StrategyEvaluation[],
  validations: AgentValidation[],
  now = Math.floor(Date.now() / 1000),
): CollectiveCandidate | null {
  const candidates = evaluations.flatMap(e => e.candidate ? [e.candidate] : []);
  if (!candidates.length) return null;
  const eligible = candidates.flatMap(candidate => {
    const metric = validations.find(v =>
      v.strategyId === candidate.strategyId &&
      v.symbol === candidate.symbol &&
      v.outOfSampleTrades >= MIN_OUT_OF_SAMPLE_TRADES &&
      v.profitFactor >= MIN_PROFIT_FACTOR &&
      v.expectancyR > MIN_EXPECTANCY_R &&
      v.maxDrawdownR <= MAX_DRAWDOWN_R &&
      now - v.validatedAt <= MAX_VALIDATION_AGE_DAYS * 86400 &&
      v.validatedAt <= now
    );
    if (!metric) return [];
    // Conservative weight: reward expectancy and PF, cap each agent's influence.
    const weight = Math.min(3, Math.max(0, metric.expectancyR) * Math.min(metric.profitFactor, 2));
    return weight > 0 ? [{ candidate, weight }] : [];
  });
  if (!eligible.length) return null;
  const buy = eligible.filter(x => x.candidate.direction === "BUY").reduce((s,x)=>s+x.weight,0);
  const sell = eligible.filter(x => x.candidate.direction === "SELL").reduce((s,x)=>s+x.weight,0);
  const total = buy + sell;
  if (total <= 0 || Math.max(buy,sell) / total < 0.75) return null;
  const direction = buy > sell ? "BUY" : "SELL";
  const aligned = eligible.filter(x => x.candidate.direction === direction);
  const weightTotal = aligned.reduce((s,x)=>s+x.weight,0);
  const avg = (pick: (c: CandidateSignal) => number) => aligned.reduce((s,x)=>s+pick(x.candidate)*x.weight,0)/weightTotal;
  const first = aligned[0].candidate;
  return {
    symbol:first.symbol, direction,
    contributors:aligned.map(x=>({strategyId:x.candidate.strategyId,weight:Number((x.weight/weightTotal).toFixed(4))})),
    entry:avg(c=>c.entry), stopLoss:avg(c=>c.stopLoss),
    takeProfits:[avg(c=>c.takeProfits[0]),avg(c=>c.takeProfits[1]),avg(c=>c.takeProfits[2])],
    createdAt:Math.min(...aligned.map(x=>x.candidate.createdAt)),
    status:"CANDIDATE_ONLY",
    note:"Convergence pondérée d'agents disposant de résultats hors échantillon validés. Ce candidat n'est pas un signal publiable tant que le protocole de validation complet n'est pas terminé.",
  };
}
