import type { MarketCandle } from "./types";

export type MarketSeries = { symbol: string; candles: MarketCandle[] };
export type CorrelationPair = {
  left: string;
  right: string;
  observations: number;
  correlation: number | null;
  status: "VALID" | "INSUFFICIENT_DATA" | "CONSTANT_SERIES";
};
export type CorrelationReport = {
  status: "READY" | "INSUFFICIENT_DATA" | "INVALID_INPUT";
  pairs: CorrelationPair[];
  highlyCorrelatedPairs: CorrelationPair[];
  limitations: string[];
};

const LIMITATIONS = [
  "Corrélations calculées sur les rendements logarithmiques de clôture alignés par horodatage exact.",
  "Une corrélation historique ne garantit pas la dépendance future et peut changer brutalement en période de stress.",
  "Les séries avec des horaires ou fréquences différents ne sont pas interpolées : seuls les horodatages communs sont utilisés.",
  "La corrélation ne mesure ni causalité, ni risque de gap, ni liquidité, ni exposition réelle par contrat."
];

/** Pairwise Pearson correlation of timestamp-aligned log returns. */
export function analyzeMarketCorrelations(input: {
  series: MarketSeries[];
  minObservations?: number;
  highCorrelationThreshold?: number;
}): CorrelationReport {
  const min = input.minObservations ?? 30;
  const threshold = input.highCorrelationThreshold ?? 0.8;
  if (!Array.isArray(input.series) || !Number.isInteger(min) || min < 3 ||
      !Number.isFinite(threshold) || threshold <= 0 || threshold > 1) {
    return { status: "INVALID_INPUT", pairs: [], highlyCorrelatedPairs: [], limitations: LIMITATIONS };
  }
  const seen = new Set<string>();
  const maps = new Map<string, Map<string, number>>();
  for (const item of input.series) {
    if (!item || typeof item.symbol !== "string" || !item.symbol.trim() ||
        seen.has(item.symbol) || !Array.isArray(item.candles)) {
      return { status: "INVALID_INPUT", pairs: [], highlyCorrelatedPairs: [], limitations: LIMITATIONS };
    }
    seen.add(item.symbol);
    const sorted = [...item.candles].sort((a,b)=>a.epoch-b.epoch);
    const closes = new Map<number, number>();
    for (let i=0;i<sorted.length;i++) {
      const c=sorted[i];
      if (!Number.isFinite(c.epoch)||!Number.isFinite(c.close)||c.close<=0||
          (i>0&&c.epoch===sorted[i-1].epoch)) {
        return { status: "INVALID_INPUT", pairs: [], highlyCorrelatedPairs: [], limitations: LIMITATIONS };
      }
      closes.set(c.epoch,c.close);
    }
    const returns = new Map<string,number>();
    for (let i=1;i<sorted.length;i++) {
      // A return is identified by its exact start AND end timestamps. Matching
      // only the end timestamp would compare different holding periods after a gap.
      const interval = `${sorted[i-1].epoch}:${sorted[i].epoch}`;
      returns.set(interval,Math.log(sorted[i].close/sorted[i-1].close));
    }
    maps.set(item.symbol,returns);
  }
  const symbols=[...maps.keys()];
  const pairs:CorrelationPair[]=[];
  for(let i=0;i<symbols.length;i++) for(let j=i+1;j<symbols.length;j++) {
    const left=symbols[i],right=symbols[j],a=maps.get(left)!,b=maps.get(right)!;
    const xs:number[]=[],ys:number[]=[];
    for(const [interval,value] of a) if(b.has(interval)){xs.push(value);ys.push(b.get(interval)!);}
    if(xs.length<min){pairs.push({left,right,observations:xs.length,correlation:null,status:"INSUFFICIENT_DATA"});continue;}
    const mx=xs.reduce((s,v)=>s+v,0)/xs.length,my=ys.reduce((s,v)=>s+v,0)/ys.length;
    let cov=0,vx=0,vy=0;
    for(let k=0;k<xs.length;k++){const dx=xs[k]-mx,dy=ys[k]-my;cov+=dx*dy;vx+=dx*dx;vy+=dy*dy;}
    if(vx===0||vy===0){pairs.push({left,right,observations:xs.length,correlation:null,status:"CONSTANT_SERIES"});continue;}
    pairs.push({left,right,observations:xs.length,correlation:Math.max(-1,Math.min(1,cov/Math.sqrt(vx*vy))),status:"VALID"});
  }
  const highlyCorrelatedPairs=pairs.filter(p=>p.correlation!==null&&Math.abs(p.correlation)>=threshold);
  return {status:pairs.some(p=>p.status==="VALID")?"READY":"INSUFFICIENT_DATA",pairs,highlyCorrelatedPairs,limitations:LIMITATIONS};
}
