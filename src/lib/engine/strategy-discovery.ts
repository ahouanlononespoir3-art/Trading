import type { MarketCandle } from "./types.ts";
import { normalizeCandleSeries } from "./candle-series.ts";

export type DiscoveryFamily = "EMA_TREND" | "RSI_REVERSAL" | "BREAKOUT";
export type DiscoveryMetrics = {
  trades: number; wins: number; losses: number; winRatePercent: number | null;
  profitFactor: number | null; expectancyR: number | null; netR: number; maxDrawdownR: number;
};
export type DiscoveredStrategy = {
  id: string; family: DiscoveryFamily; parameters: Record<string, number>;
  discovery: DiscoveryMetrics; validation: DiscoveryMetrics; walkForward: DiscoveryMetrics[];
  holdout: DiscoveryMetrics; stressedHoldout: DiscoveryMetrics;
  approved: boolean; rejectionReasons: string[];
};
export type StrategyDiscoveryResult = {
  status: "COMPLETED" | "INSUFFICIENT_DATA" | "INVALID_INPUT";
  symbol: string; timeframeSeconds: number; candlesUsed: number;
  candidatesEvaluated: number; candidatesSurvivingValidation: number;
  selected: DiscoveredStrategy | null; leaderboard: DiscoveredStrategy[];
  split: { discoveryCandles: number; validationCandles: number; holdoutCandles: number };
  costR: number; stressedCostR: number; limitations: string[];
};

type Spec = { id: string; family: DiscoveryFamily; parameters: Record<string, number> };
type Trade = { resultR: number; exitIndex: number };
const LIMITATIONS = [
  "Exploration déterministe d'une bibliothèque de règles explicables ; ce moteur n'invente pas librement de nouveaux indicateurs.",
  "Séparation chronologique stricte : découverte 60 %, validation 20 %, test final 20 %, avec trois fenêtres walk-forward non chevauchantes dans la période initiale.",
  "Les règles sont évaluées sur OHLC ; si stop et objectif sont touchés dans la même bougie, le stop est prioritaire.",
  "Entrée au prochain open, stop ATR et objectif fixe ; les gaps sont exécutés au prix d'ouverture observé.",
  "Les coûts sont exprimés en R et doivent être calibrés sur le contrat Deriv. Le stress test augmente les coûts de 50 % et ajoute 0,02 R.",
  "Pas de profondeur de marché, spread variable, latence, glissement dépendant de la volatilité, financement ni contraintes de portefeuille.",
  "La recherche de nombreuses variantes crée un biais de sélection. Une réussite sur ce seul historique ne prouve pas une rentabilité future.",
  "Les variantes approuvées entrent en paper trading prospectif avant de produire des signaux virtuels confirmés ; aucun ordre réel n'est envoyé."
];

function ema(values: number[], period: number): number[] {
  const out = Array(values.length).fill(Number.NaN), alpha = 2 / (period + 1);
  let value = values[0];
  for (let i = 0; i < values.length; i++) { value = i ? values[i] * alpha + value * (1 - alpha) : values[i]; out[i] = value; }
  return out;
}
function rsi(values: number[], period: number): number[] {
  const out = Array(values.length).fill(Number.NaN);
  let gains = 0, losses = 0;
  for (let i = 1; i <= period && i < values.length; i++) {
    const d = values[i] - values[i - 1]; gains += Math.max(0, d); losses += Math.max(0, -d);
  }
  if (values.length > period) {
    let avgGain = gains / period, avgLoss = losses / period;
    out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    for (let i = period + 1; i < values.length; i++) {
      const d = values[i] - values[i - 1]; avgGain = (avgGain * (period - 1) + Math.max(0, d)) / period;
      avgLoss = (avgLoss * (period - 1) + Math.max(0, -d)) / period;
      out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }
  }
  return out;
}
function atr(c: MarketCandle[], period = 14): number[] {
  const out = Array(c.length).fill(Number.NaN), tr = c.map((v, i) => i ? Math.max(v.high-v.low, Math.abs(v.high-c[i-1].close), Math.abs(v.low-c[i-1].close)) : v.high-v.low);
  for (let i = period - 1; i < c.length; i++) out[i] = tr.slice(i-period+1, i+1).reduce((a,b)=>a+b,0)/period;
  return out;
}
function buildSpecs(): Spec[] {
  const specs: Spec[] = [];
  for (const fast of [5, 8, 12]) for (const slow of [20, 30]) for (const rewardRisk of [1.5, 2]) specs.push({id:`ema-${fast}-${slow}-${rewardRisk}`,family:"EMA_TREND",parameters:{fast,slow,rewardRisk,stopAtr:1.5,holdBars:12}});
  for (const period of [7, 14]) for (const threshold of [25, 30, 35]) for (const rewardRisk of [1.5, 2]) specs.push({id:`rsi-${period}-${threshold}-${rewardRisk}`,family:"RSI_REVERSAL",parameters:{period,threshold,rewardRisk,stopAtr:1.5,holdBars:10}});
  for (const lookback of [10, 20, 30]) for (const rewardRisk of [1.5, 2]) specs.push({id:`breakout-${lookback}-${rewardRisk}`,family:"BREAKOUT",parameters:{lookback,rewardRisk,stopAtr:1.5,holdBars:12}});
  return specs;
}
function signal(spec: Spec, i: number, c: MarketCandle[], indicators: Map<string, number[]>): -1|0|1 {
  const p = spec.parameters;
  if (spec.family === "EMA_TREND") {
    const fast=indicators.get("ema"+p.fast)!, slow=indicators.get("ema"+p.slow)!;
    return fast[i] > slow[i] && c[i].close > fast[i] && c[i-1].close <= fast[i-1] ? 1
      : fast[i] < slow[i] && c[i].close < fast[i] && c[i-1].close >= fast[i-1] ? -1 : 0;
  }
  if (spec.family === "RSI_REVERSAL") {
    const values=indicators.get("rsi"+p.period)!;
    return values[i-1] < p.threshold && values[i] >= p.threshold ? 1
      : values[i-1] > 100-p.threshold && values[i] <= 100-p.threshold ? -1 : 0;
  }
  const prior=c.slice(i-p.lookback,i);
  const high=Math.max(...prior.map(v=>v.high)), low=Math.min(...prior.map(v=>v.low));
  return c[i].close > high ? 1 : c[i].close < low ? -1 : 0;
}
function metrics(trades: Trade[]): DiscoveryMetrics {
  const wins=trades.filter(t=>t.resultR>0), losses=trades.filter(t=>t.resultR<0);
  const positive=wins.reduce((s,t)=>s+t.resultR,0), negative=Math.abs(losses.reduce((s,t)=>s+t.resultR,0));
  let equity=0, peak=0, drawdown=0;
  for(const t of [...trades].sort((a,b)=>a.exitIndex-b.exitIndex)){equity+=t.resultR;peak=Math.max(peak,equity);drawdown=Math.max(drawdown,peak-equity);}
  return {trades:trades.length,wins:wins.length,losses:losses.length,winRatePercent:trades.length?wins.length/trades.length*100:null,
    profitFactor:negative>0?positive/negative:positive>0?null:0,expectancyR:trades.length?(positive-negative)/trades.length:null,netR:positive-negative,maxDrawdownR:drawdown};
}
function simulate(spec: Spec, c: MarketCandle[], indicators: Map<string,number[]>, start: number, end: number, costR: number): DiscoveryMetrics {
  const volatility=indicators.get("atr")!, trades:Trade[]=[];
  let blockedUntil=start;
  for(let i=Math.max(start,Math.max(35,Number(spec.parameters.lookback??spec.parameters.slow??spec.parameters.period)+2));i<end-1;i++){
    if(i<blockedUntil) continue;
    const direction=signal(spec,i,c,indicators), risk=volatility[i]*spec.parameters.stopAtr;
    if(!direction||!Number.isFinite(risk)||risk<=0) continue;
    const entryIndex=i+1, entry=c[entryIndex].open, stop=entry-direction*risk, target=entry+direction*risk*spec.parameters.rewardRisk;
    let result:number|null=null, exitIndex=end;
    const expiry=Math.min(end,entryIndex+spec.parameters.holdBars+1);
    for(let j=entryIndex;j<expiry;j++){
      const bar=c[j];
      const stopGap=direction===1?bar.open<=stop:bar.open>=stop;
      const targetGap=direction===1?bar.open>=target:bar.open<=target;
      const stopHit=stopGap||(direction===1?bar.low<=stop:bar.high>=stop);
      const targetHit=targetGap||(direction===1?bar.high>=target:bar.low<=target);
      if(stopHit){const exit=stopGap?bar.open:stop;result=(exit-entry)*direction/risk-costR;exitIndex=j;break;}
      if(targetHit){const exit=targetGap?bar.open:target;result=(exit-entry)*direction/risk-costR;exitIndex=j;break;}
    }
    if(result===null && expiry<end){const exit=c[expiry-1].close;result=(exit-entry)*direction/risk-costR;exitIndex=expiry-1;}
    if(result!==null){trades.push({resultR:result,exitIndex});blockedUntil=exitIndex+1;}
  }
  return metrics(trades);
}
function validCandles(c: MarketCandle[], timeframe: number): boolean {
  return Array.isArray(c)&&c.length>=400&&Number.isSafeInteger(timeframe)&&timeframe>0&&c.every((v,i)=>
    !!v&&Number.isSafeInteger(v.epoch)&&v.epoch>0&&v.epoch%timeframe===0&&[v.open,v.high,v.low,v.close].every(Number.isFinite)&&
    v.open>0&&v.low>0&&v.close>0&&v.high>=Math.max(v.open,v.low,v.close)&&v.low<=Math.min(v.open,v.high,v.close)&&
    (!i||v.epoch-c[i-1].epoch===timeframe));
}
function passes(m: DiscoveryMetrics, minimumTrades: number): boolean {
  return m.trades>=minimumTrades&&m.expectancyR!==null&&m.expectancyR>0.02&&m.netR>0&&
    (m.profitFactor===null||m.profitFactor>=1.1)&&m.maxDrawdownR<Math.max(8,m.netR*1.5);
}

/** Autonomous, deterministic strategy discovery. It never promotes a strategy into live execution. */
export function discoverStrategies(input: {symbol:string;timeframeSeconds:number;candles:MarketCandle[];costR?:number;minimumTrades?:number}): StrategyDiscoveryResult {
  const {symbol,timeframeSeconds}=input, rawCandles=input.candles, costR=input.costR??0.04, minimumTrades=input.minimumTrades??8;
  const base={symbol,timeframeSeconds,candlesUsed:Array.isArray(rawCandles)?rawCandles.length:0,candidatesEvaluated:0,candidatesSurvivingValidation:0,
    selected:null as DiscoveredStrategy|null,leaderboard:[] as DiscoveredStrategy[],split:{discoveryCandles:0,validationCandles:0,holdoutCandles:0},
    costR,stressedCostR:costR*1.5+0.02,limitations:LIMITATIONS};
  if(!symbol||!Number.isSafeInteger(timeframeSeconds)||timeframeSeconds<=0||!Array.isArray(rawCandles)||!Number.isSafeInteger(minimumTrades)||minimumTrades<3||!Number.isFinite(costR)||costR<0)return {...base,status:"INVALID_INPUT"};
  const latestEpoch=rawCandles.reduce((latest,candle)=>Math.max(latest,Number(candle?.epoch)||0),0);
  const normalized=normalizeCandleSeries(rawCandles,timeframeSeconds,latestEpoch+timeframeSeconds,400);
  if(!normalized.valid)return {...base,candlesUsed:normalized.analysisCandles.length||normalized.candles.length,status:"INSUFFICIENT_DATA"};
  const candles=normalized.analysisCandles;
  base.candlesUsed=candles.length;
  if(!validCandles(candles,timeframeSeconds))return {...base,status:"INSUFFICIENT_DATA"};
  const discoveryEnd=Math.floor(candles.length*.6), validationEnd=Math.floor(candles.length*.8);
  base.split={discoveryCandles:discoveryEnd,validationCandles:validationEnd-discoveryEnd,holdoutCandles:candles.length-validationEnd};
  const closes=candles.map(v=>v.close), indicators=new Map<string,number[]>();
  for(const period of [5,8,12,20,30]) indicators.set("ema"+period,ema(closes,period));
  for(const period of [7,14]) indicators.set("rsi"+period,rsi(closes,period));
  indicators.set("atr",atr(candles));
  const specs=buildSpecs();
  const walkForwardMinimum=Math.max(5,Math.floor(minimumTrades*.6));
  const evaluated=specs.map(spec=>{
    const discovery=simulate(spec,candles,indicators,0,discoveryEnd,costR);
    const validation=simulate(spec,candles,indicators,discoveryEnd,validationEnd,costR);
    const walkForward=[
      simulate(spec,candles,indicators,0,Math.floor(candles.length*.2),costR),
      simulate(spec,candles,indicators,Math.floor(candles.length*.2),Math.floor(candles.length*.4),costR),
      simulate(spec,candles,indicators,Math.floor(candles.length*.4),discoveryEnd,costR)
    ];
    const walkForwardPasses=walkForward.filter(m=>passes(m,walkForwardMinimum)).length;
    return {spec,discovery,validation,walkForward,walkForwardPasses};
  }).filter(v=>passes(v.discovery,minimumTrades)&&passes(v.validation,minimumTrades)&&v.walkForwardPasses>=2)
    .sort((a,b)=>(b.validation.expectancyR??-Infinity)-(a.validation.expectancyR??-Infinity)||(b.validation.netR-a.validation.netR));
  const leaderboard:DiscoveredStrategy[]=evaluated.slice(0,5).map(({spec,discovery,validation,walkForward})=>{
    const holdout=simulate(spec,candles,indicators,validationEnd,candles.length,costR);
    const stressedHoldout=simulate(spec,candles,indicators,validationEnd,candles.length,costR*1.5+0.02);
    const reasons:string[]=[];
    if(!passes(holdout,minimumTrades))reasons.push("Le test final indépendant ne satisfait pas les seuils de rentabilité nette et de robustesse.");
    if(!passes(stressedHoldout,minimumTrades))reasons.push("La stratégie échoue au test final avec coûts majorés.");
    return {id:spec.id,family:spec.family,parameters:spec.parameters,discovery,validation,walkForward,holdout,stressedHoldout,approved:reasons.length===0,rejectionReasons:reasons};
  });
  const selected=leaderboard.find(v=>v.approved)??null;
  return {...base,status:"COMPLETED",candidatesEvaluated:specs.length,candidatesSurvivingValidation:evaluated.length,selected,leaderboard};
}


/** Evaluate the latest closed candle; callers must supply a fresh live quote for virtual entry. */
export function evaluateLatestDiscoverySignal(input:{
 family:DiscoveryFamily;parameters:Record<string,number|string>;candles:MarketCandle[];timeframeSeconds:number;
}):{direction:"long"|"short";risk:number;rewardRisk:number;signalCandleAt:number}|null{
 const {family,parameters}=input,rawCandles=input.candles;
 if(!Array.isArray(rawCandles)||!Number.isSafeInteger(input.timeframeSeconds)||input.timeframeSeconds<=0)return null;
 const latestEpoch=rawCandles.reduce((latest,candle)=>Math.max(latest,Number(candle?.epoch)||0),0);
 const normalized=normalizeCandleSeries(rawCandles,input.timeframeSeconds,latestEpoch+input.timeframeSeconds,400);
 if(!normalized.valid)return null;
 const candles=normalized.analysisCandles;
 if(!validCandles(candles,input.timeframeSeconds))return null;
 const index=candles.length-1;
 const closes=candles.map(v=>v.close),indicators=new Map<string,number[]>();
 for(const period of [5,8,12,20,30])indicators.set("ema"+period,ema(closes,period));
 for(const period of [7,14])indicators.set("rsi"+period,rsi(closes,period));
 indicators.set("atr",atr(candles));
 const numericParameters=Object.fromEntries(Object.entries(parameters).filter((entry):entry is [string,number]=>typeof entry[1]==="number")) as Record<string,number>;
 const spec:Spec={id:"forward-"+family.toLowerCase(),family,parameters:numericParameters};
 const direction=signal(spec,index,candles,indicators);
 const risk=indicators.get("atr")![index]*Number(numericParameters.stopAtr||1.5);
 const rewardRisk=Number(numericParameters.rewardRisk||1.5);
 if(!direction||!Number.isFinite(risk)||risk<=0||!Number.isFinite(rewardRisk)||rewardRisk<=0)return null;
 return {direction:direction===1?"long":"short",risk,rewardRisk,signalCandleAt:candles[index].epoch};
}
