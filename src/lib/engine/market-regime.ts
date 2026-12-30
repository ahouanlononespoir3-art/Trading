import type { MarketCandle } from "./types.ts";

export type MarketRegime = {
  label: "INSUFFICIENT_DATA" | "TREND_UP" | "TREND_DOWN" | "RANGE" | "HIGH_VOLATILITY" | "TRANSITION";
  confidence: number;
  realizedVolatilityPercent: number;
  directionalEfficiency: number;
  trendStrengthPercent: number;
  atrPercent: number;
  observations: number;
  explanation: string[];
};

export function classifyMarketRegime(candles: MarketCandle[], lookback = 50): MarketRegime {
  const empty: MarketRegime = {
    label: "INSUFFICIENT_DATA", confidence: 0, realizedVolatilityPercent: 0,
    directionalEfficiency: 0, trendStrengthPercent: 0, atrPercent: 0,
    observations: 0, explanation: ["Historique clôturé insuffisant."]
  };
  if (!Array.isArray(candles) || !Number.isSafeInteger(lookback) || lookback < 20 || candles.length < lookback + 1) return empty;
  const slice = candles.slice(-(lookback + 1));
  if (slice.some((c, i) => !c || ![c.open,c.high,c.low,c.close].every(Number.isFinite) ||
      c.close <= 0 || c.low <= 0 || c.high < Math.max(c.open,c.close,c.low) ||
      c.low > Math.min(c.open,c.close,c.high) || (i > 0 && c.epoch <= slice[i-1].epoch))) return empty;
  const interval = slice[1].epoch - slice[0].epoch;
  if (!Number.isSafeInteger(interval) || interval <= 0 || slice.some((c,i) => i > 0 && c.epoch - slice[i-1].epoch > Math.max(interval * 2, 72 * 60 * 60))) {
    return { ...empty, explanation: ["Série discontinue : le régime n’est pas estimé en franchissant une interruption de marché ou de données."] };
  }
  const closes = slice.map(c => c.close);
  const returns = closes.slice(1).map((v,i) => v / closes[i] - 1);
  const mean = returns.reduce((a,b)=>a+b,0) / returns.length;
  const volatility = Math.sqrt(returns.reduce((a,b)=>a+(b-mean)**2,0)/returns.length) * 100;
  const netMove = Math.abs(closes.at(-1)! - closes[0]);
  const path = closes.slice(1).reduce((sum,v,i)=>sum+Math.abs(v-closes[i]),0);
  const efficiency = path > 0 ? netMove/path : 0;
  const smaFast = closes.slice(-10).reduce((a,b)=>a+b,0)/10;
  const smaSlow = closes.reduce((a,b)=>a+b,0)/closes.length;
  const trendStrength = Math.abs(smaFast-smaSlow)/Math.max(Math.abs(smaSlow),1e-12)*100;
  const trueRanges = slice.slice(1).map((c,i)=>Math.max(c.high-c.low,Math.abs(c.high-slice[i].close),Math.abs(c.low-slice[i].close)));
  const atr = trueRanges.reduce((a,b)=>a+b,0)/trueRanges.length;
  const atrPercent = atr / closes.at(-1)! * 100;
  let label: MarketRegime["label"], confidence: number, explanation: string[];
  if (volatility >= 0.4 || atrPercent >= 0.8) {
    label="HIGH_VOLATILITY"; confidence=Math.min(0.98,0.55+Math.max(volatility/1.5,atrPercent/3)*0.3);
    explanation=["Volatilité réalisée ou ATR relatif élevé.","Réduire l'exposition et vérifier les coûts avant toute décision."];
  } else if (efficiency >= 0.42 && trendStrength >= 0.025) {
    label=closes.at(-1)! >= closes[0] ? "TREND_UP" : "TREND_DOWN";
    confidence=Math.min(0.95,0.5+efficiency*0.45);
    explanation=["Déplacement net important par rapport au chemin parcouru.","Direction estimée à partir des clôtures observées."];
  } else if (efficiency <= 0.22) {
    label="RANGE"; confidence=Math.min(0.9,0.55+(0.22-efficiency)*1.4);
    explanation=["Faible efficacité directionnelle sur la fenêtre.","Risque de faux signaux de cassure."];
  } else {
    label="TRANSITION"; confidence=0.5;
    explanation=["Signaux de tendance et de range contradictoires.","Régime incertain : éviter de surinterpréter le classement."];
  }
  return {label,confidence,realizedVolatilityPercent:volatility,directionalEfficiency:efficiency,trendStrengthPercent:trendStrength,atrPercent,observations:lookback,explanation};
}
