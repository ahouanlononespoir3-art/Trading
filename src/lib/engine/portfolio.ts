import type { BacktestTrade } from "./backtest";

export type PortfolioRunInput = { symbol: string; timeframeSeconds: number; trades: BacktestTrade[] };
export type PortfolioTradeInput = { symbol: string; timeframeSeconds: number; trade: BacktestTrade };
export type PortfolioSelection = PortfolioTradeInput & { reservationEndEpoch: number };
export type PortfolioBacktestResult = {
  policy: { maxConcurrentPositions: number; onePositionPerSymbol: boolean };
  inputTrades: number; acceptedTrades: PortfolioSelection[];
  rejectedDuplicate: number; rejectedInvalid: number; rejectedSymbolConflict: number; rejectedCapacity: number;
  unresolved: number; decided: number; wins: number; losses: number; winRatePercent: number | null;
  grossNetR: number; costsR: number; netR: number; expectancyR: number | null;
  profitFactor: number | null; maxDrawdownR: number; limitations: string[];
};

/** Deterministic risk-normalized portfolio selection across single-market walk-forward runs. */
export function buildPortfolioBacktest(input: {
  runs: PortfolioRunInput[]; maxConcurrentPositions?: number; onePositionPerSymbol?: boolean;
}): PortfolioBacktestResult {
  const maxConcurrentPositions = input.maxConcurrentPositions ?? 3;
  const onePositionPerSymbol = input.onePositionPerSymbol ?? true;
  const result: PortfolioBacktestResult = {
    policy: { maxConcurrentPositions, onePositionPerSymbol },
    inputTrades: Array.isArray(input.runs) ? input.runs.reduce((sum, run) => sum + (Array.isArray(run?.trades) ? run.trades.length : 0), 0) : 0,
    acceptedTrades: [], rejectedDuplicate: 0, rejectedInvalid: 0, rejectedSymbolConflict: 0, rejectedCapacity: 0,
    unresolved: 0, decided: 0, wins: 0, losses: 0, winRatePercent: null,
    grossNetR: 0, costsR: 0, netR: 0, expectancyR: null, profitFactor: null, maxDrawdownR: 0,
    limitations: [
      "Tri chronologique déterministe ; les égalités sont départagées par symbole, unité, stratégie et identifiant.",
      "Une seule position active par symbole évite de compter plusieurs stratégies/unités du même indice comme expositions indépendantes.",
      "La limite de positions simultanées est globale à tous les symboles ; les signaux rejetés sont comptabilisés.",
      "Les résultats sont additionnés en R par trade ; capital, taille de position, marge, levier et corrélations inter-indices ne sont pas simulés.",
      "Les positions non décidées réservent leur exposition jusqu'à validUntil, mais sont exclues des métriques de performance.",
      "Les coûts doivent déjà être intégrés dans resultR par le backtest source ; aucune condition de contrat Deriv n'est inventée.",
      "Ce modèle est une règle de recherche, pas un simulateur d'exécution Deriv ni une preuve de rentabilité.",
    ],
  };
  if (!Array.isArray(input.runs) || !Number.isSafeInteger(maxConcurrentPositions) || maxConcurrentPositions < 1 || maxConcurrentPositions > 100) {
    result.rejectedInvalid = result.inputTrades; return result;
  }
  const flattened: PortfolioTradeInput[] = [];
  for (const run of input.runs) {
    if (!run || typeof run.symbol !== "string" || !run.symbol.trim() ||
        !Number.isSafeInteger(run.timeframeSeconds) || run.timeframeSeconds <= 0 || !Array.isArray(run.trades)) {
      result.rejectedInvalid += Array.isArray(run?.trades) ? run.trades.length : 0; continue;
    }
    for (const trade of run.trades) flattened.push({ symbol: run.symbol, timeframeSeconds: run.timeframeSeconds, trade });
  }
  const valid: PortfolioTradeInput[] = [], seen = new Set<string>();
  for (const item of flattened) {
    const t = item.trade;
    if (!t || !t.id || !Number.isSafeInteger(t.entryEpoch) || !Number.isSafeInteger(t.validUntil) ||
        t.entryEpoch <= 0 || t.validUntil <= t.entryEpoch ||
        !["TP_HIT","SL_HIT","EXPIRED","AMBIGUOUS","OPEN"].includes(t.outcome) ||
        !Number.isFinite(t.costR) || t.costR < 0 ||
        ((t.outcome === "TP_HIT" || t.outcome === "SL_HIT")
          ? t.resultR === null || !Number.isFinite(t.resultR) || t.exitEpoch === null || !Number.isSafeInteger(t.exitEpoch) || t.exitEpoch < t.entryEpoch
          : t.resultR !== null)) { result.rejectedInvalid++; continue; }
    const key = `${item.symbol}|${item.timeframeSeconds}|${t.id}`;
    if (seen.has(key)) { result.rejectedDuplicate++; continue; }
    seen.add(key); valid.push(item);
  }
  valid.sort((a,b) => a.trade.entryEpoch-b.trade.entryEpoch || a.symbol.localeCompare(b.symbol) ||
    a.timeframeSeconds-b.timeframeSeconds || a.trade.strategyId.localeCompare(b.trade.strategyId) || a.trade.id.localeCompare(b.trade.id));
  const active: PortfolioSelection[] = [];
  for (const item of valid) {
    const entry = item.trade.entryEpoch;
    for (let i=active.length-1;i>=0;i--) if (active[i].reservationEndEpoch <= entry) active.splice(i,1);
    if (onePositionPerSymbol && active.some(p=>p.symbol===item.symbol)) { result.rejectedSymbolConflict++; continue; }
    if (active.length>=maxConcurrentPositions) { result.rejectedCapacity++; continue; }
    const hasTerminalExit = ["TP_HIT","SL_HIT","AMBIGUOUS","EXPIRED"].includes(item.trade.outcome);
    const reservationEndEpoch = hasTerminalExit && item.trade.exitEpoch !== null ? item.trade.exitEpoch+1 : item.trade.validUntil;
    const accepted={...item,reservationEndEpoch}; result.acceptedTrades.push(accepted); active.push(accepted);
  }
  const decided = result.acceptedTrades.filter(({trade})=>
    (trade.outcome==="TP_HIT"||trade.outcome==="SL_HIT")&&trade.resultR!==null)
    .sort((a,b)=>(a.trade.exitEpoch??a.trade.entryEpoch)-(b.trade.exitEpoch??b.trade.entryEpoch));
  result.unresolved=result.acceptedTrades.length-decided.length; result.decided=decided.length;
  result.wins=decided.filter(({trade})=>trade.resultR!>0).length; result.losses=decided.length-result.wins;
  result.winRatePercent=decided.length?result.wins/decided.length*100:null;
  result.grossNetR=decided.reduce((s,{trade})=>s+(trade.grossResultR??0),0);
  result.costsR=decided.reduce((s,{trade})=>s+trade.costR,0);
  result.netR=decided.reduce((s,{trade})=>s+trade.resultR!,0);
  result.expectancyR=decided.length?result.netR/decided.length:null;
  const winningR=decided.reduce((s,{trade})=>s+Math.max(0,trade.resultR!),0);
  const losingR=Math.abs(decided.reduce((s,{trade})=>s+Math.min(0,trade.resultR!),0));
  result.profitFactor=decided.length&&losingR>0?winningR/losingR:null;
  let equity=0,peak=0;
  for(const {trade} of decided){equity+=trade.resultR!;peak=Math.max(peak,equity);result.maxDrawdownR=Math.max(result.maxDrawdownR,peak-equity);}
  return result;
}
