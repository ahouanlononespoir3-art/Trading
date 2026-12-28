import type { CandidateSignal, MarketCandle } from "./types";

export type PaperTrade = {
  candidateId: string;
  symbol: string;
  strategyId: CandidateSignal["strategyId"];
  direction: CandidateSignal["direction"];
  entry: number;
  exit: number;
  entryEpoch: number;
  exitEpoch: number;
  grossR: number;
  costsR: number;
  netR: number;
  outcome: "WIN" | "LOSS" | "BREAKEVEN";
  exitReason: "TAKE_PROFIT" | "STOP_LOSS" | "EXPIRED" | "END_OF_DATA";
};

export type PaperReplayResult = {
  status: "COMPLETED" | "INVALID_INPUT" | "NO_MATCHED_TRADES";
  trades: PaperTrade[];
  pending: string[];
  rejected: Array<{ candidateId: string; reason: string }>;
  metrics: {
    decided: number;
    wins: number;
    losses: number;
    breakeven: number;
    winRatePercent: number | null;
    grossR: number;
    costsR: number;
    netR: number;
    maxDrawdownR: number;
    profitFactor: number | null;
    expectancyR: number | null;
  };
  limitations: string[];
};

/**
 * Deterministic OHLC paper replay. A candidate can only fill on a candle
 * strictly after its creation time. If both stop and target are touched in
 * one candle, stop is assumed first (conservative). No broker orders are sent.
 */
export function replayPaperCandidates(input: {
  candidates: CandidateSignal[];
  candles: MarketCandle[];
  costsR?: number;
}): PaperReplayResult {
  const costsR = input.costsR ?? 0;
  const limitations = [
    "Simulation OHLC : l'ordre réel des mouvements à l'intérieur d'une bougie est inconnu.",
    "Si stop et objectif sont touchés dans la même bougie, le stop est compté en premier par prudence. Un objectif touché uniquement dans la bougie d’entrée n’est pas crédité, car son ordre par rapport au remplissage est inconnu.",
    "Le remplissage à l'entrée suppose un passage du cours dans le niveau ; profondeur, latence et liquidité ne sont pas modélisées.",
    "Les coûts sont un forfait en R par trade et doivent être calibrés au contrat Deriv.",
    "Les trades sont évalués indépendamment : aucune concurrence de capital, corrélation ou limite de positions simultanées.",
    "Simulation historique uniquement : aucun ordre n'est transmis à Deriv."
  ];
  const emptyMetrics = { decided: 0, wins: 0, losses: 0, breakeven: 0, winRatePercent: null, grossR: 0, costsR: 0, netR: 0, maxDrawdownR: 0, profitFactor: null, expectancyR: null };
  const base = { trades: [] as PaperTrade[], pending: [] as string[], rejected: [] as Array<{candidateId:string;reason:string}>, metrics: emptyMetrics, limitations };
  if (!Array.isArray(input.candidates) || !Array.isArray(input.candles) ||
      !Number.isFinite(costsR) || costsR < 0) return { ...base, status: "INVALID_INPUT" };
  const candles = [...input.candles].sort((a,b)=>a.epoch-b.epoch);
  if (candles.some((c,i)=>!Number.isFinite(c.epoch)||!Number.isFinite(c.open)||!Number.isFinite(c.high)||!Number.isFinite(c.low)||!Number.isFinite(c.close)||c.low<=0||c.high<c.low||c.open<c.low||c.open>c.high||c.close<c.low||c.close>c.high||(i>0&&c.epoch<=candles[i-1].epoch))) return { ...base, status: "INVALID_INPUT" };
  const trades: PaperTrade[] = [];
  const pending: string[] = [];
  const rejected: Array<{candidateId:string;reason:string}> = [];
  for (const candidate of input.candidates) {
    if (!candidate?.id || !candidate.symbol || !Number.isFinite(candidate.createdAt) ||
        !Number.isFinite(candidate.validUntil) || !Number.isFinite(candidate.entry) ||
        !Number.isFinite(candidate.stopLoss) || !Number.isFinite(candidate.takeProfit) ||
        !Number.isFinite(candidate.riskDistance) || candidate.entry<=0 || candidate.riskDistance<=0 ||
        (candidate.direction==="BUY" ? !(candidate.stopLoss<candidate.entry&&candidate.takeProfit>candidate.entry) : !(candidate.stopLoss>candidate.entry&&candidate.takeProfit<candidate.entry)) ||
        Math.abs(Math.abs(candidate.entry-candidate.stopLoss)-candidate.riskDistance)>Math.max(1e-8,candidate.riskDistance*1e-5)) {
      rejected.push({candidateId:candidate?.id??"unknown",reason:"Niveaux, direction ou horodatage invalides."}); continue;
    }
    let filled=false, closed=false, entryCandleEpoch:number|null=null;
    for (const candle of candles) {
      if (candle.epoch<=candidate.createdAt) continue;
      if (candle.epoch>candidate.validUntil) break;
      if (!filled) {
        if (candle.low>candidate.entry||candle.high<candidate.entry) continue;
        filled=true;
        entryCandleEpoch=candle.epoch;
      }
      const stopHit=candidate.direction==="BUY"?candle.low<=candidate.stopLoss:candle.high>=candidate.stopLoss;
      const targetHit=candidate.direction==="BUY"?candle.high>=candidate.takeProfit:candle.low<=candidate.takeProfit;
      let exit:number|undefined, reason:PaperTrade["exitReason"];
      if (stopHit) { exit=candle.open!==undefined&&(candidate.direction==="BUY"?candle.open<candidate.stopLoss:candle.open>candidate.stopLoss)?candle.open:candidate.stopLoss; reason="STOP_LOSS"; }
      else if (targetHit && candle.epoch!==entryCandleEpoch) { exit=candle.open!==undefined&&(candidate.direction==="BUY"?candle.open>candidate.takeProfit:candle.open<candidate.takeProfit)?candle.open:candidate.takeProfit; reason="TAKE_PROFIT"; }
      if (exit!==undefined) {
        const grossR=(candidate.direction==="BUY"?exit-candidate.entry:candidate.entry-exit)/candidate.riskDistance;
        const netR=grossR-costsR;
        trades.push({candidateId:candidate.id,symbol:candidate.symbol,strategyId:candidate.strategyId,direction:candidate.direction,entry:candidate.entry,exit,entryEpoch:entryCandleEpoch!,exitEpoch:candle.epoch,grossR,costsR,netR,outcome:netR>1e-9?"WIN":netR< -1e-9?"LOSS":"BREAKEVEN",exitReason:reason!});
        closed=true; break;
      }
    }
    if (!closed) {
      if (filled) pending.push(candidate.id+": position ouverte à la fin de l'historique");
      else pending.push(candidate.id+": entrée non exécutée dans la fenêtre");
    }
  }
  // Portfolio drawdown must follow the actual exit chronology, not candidate input order.\n  trades.sort((a,b)=>a.exitEpoch-b.exitEpoch||a.entryEpoch-b.entryEpoch||a.candidateId.localeCompare(b.candidateId));\n  const wins=trades.filter(t=>t.netR>1e-9), losses=trades.filter(t=>t.netR< -1e-9), breakeven=trades.length-wins.length-losses.length;
  let equity=0, peak=0, maxDrawdownR=0;
  for (const trade of trades) { equity+=trade.netR; peak=Math.max(peak,equity); maxDrawdownR=Math.max(maxDrawdownR,peak-equity); }
  const grossProfit=wins.reduce((s,t)=>s+t.netR,0), grossLoss=Math.abs(losses.reduce((s,t)=>s+t.netR,0));
  const metrics={decided:trades.length,wins:wins.length,losses:losses.length,breakeven,winRatePercent:trades.length?wins.length/trades.length*100:null,grossR:trades.reduce((s,t)=>s+t.grossR,0),costsR:trades.reduce((s,t)=>s+t.costsR,0),netR:trades.reduce((s,t)=>s+t.netR,0),maxDrawdownR,profitFactor:grossLoss>0?grossProfit/grossLoss:grossProfit>0?null:0,expectancyR:trades.length?trades.reduce((s,t)=>s+t.netR,0)/trades.length:null};
  return {status:trades.length?"COMPLETED":"NO_MATCHED_TRADES",trades,pending,rejected,metrics,limitations};
}
