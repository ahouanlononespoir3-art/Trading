export type CandleBar = { epoch: number; open: number; high: number; low: number; close: number };
export type CandleSeriesResult = {
 candles: CandleBar[];
 analysisCandles: CandleBar[];
 valid: boolean;
 reason: "insufficient" | "stale" | "invalid" | "insufficient_contiguous" | null;
 gapCount: number;
 duplicateCount: number;
 invalidCount: number;
 boundaryInvalidCount: number;
};
const empty = (reason:CandleSeriesResult["reason"],invalidCount=0):CandleSeriesResult => ({
 candles:[],analysisCandles:[],valid:false,reason,gapCount:0,duplicateCount:0,invalidCount,boundaryInvalidCount:0
});
const sameBar=(a:CandleBar,b:CandleBar)=>a.epoch===b.epoch&&a.open===b.open&&a.high===b.high&&a.low===b.low&&a.close===b.close;
/**
 * Validates all closed bars. Invalid bars inside the newest analysis segment are rejected;
 * invalid rows outside that segment are reported but cannot contaminate its indicators. The strategy
 * input is restricted to the newest uninterrupted segment so indicators never bridge
 * a market-session closure or missing-data interval.
 */
export function normalizeCandleSeries(input:CandleBar[],timeframeSeconds:number,nowEpoch:number,minimumCandles=100,maximumAgeIntervals=2):CandleSeriesResult{
 if(!Array.isArray(input)||!Number.isSafeInteger(timeframeSeconds)||timeframeSeconds<=0||!Number.isFinite(nowEpoch)||!Number.isSafeInteger(minimumCandles)||minimumCandles<1||!Number.isFinite(maximumAgeIntervals)||maximumAgeIntervals<0)return empty("invalid");
 const isOpen=(b:CandleBar)=>Number.isSafeInteger(b?.epoch)&&b.epoch>0&&b.epoch<=nowEpoch&&b.epoch+timeframeSeconds>nowEpoch+1;
 const validBar=(b:CandleBar)=>!!b&&Number.isSafeInteger(b.epoch)&&b.epoch>0&&b.epoch%timeframeSeconds===0&&[b.open,b.high,b.low,b.close].every(Number.isFinite)&&b.open>0&&b.close>0&&b.low>0&&b.high>=Math.max(b.open,b.close,b.low)&&b.low<=Math.min(b.open,b.close,b.high)&&b.epoch+timeframeSeconds<=nowEpoch+1;
 const closed=input.filter(b=>!isOpen(b));
 const valid=closed.filter(validBar).slice().sort((a,b)=>a.epoch-b.epoch);
 const invalid=closed.filter(b=>!validBar(b));
 if(invalid.some(b=>!b||!Number.isSafeInteger(b.epoch)||b.epoch<=0||b.epoch>nowEpoch))return empty("invalid",invalid.length);
 const candles:CandleBar[]=[];let duplicateCount=0;
 for(const bar of valid){
  const previous=candles[candles.length-1];
  if(previous?.epoch===bar.epoch){
   duplicateCount++;
   if(!sameBar(previous,bar))return {...empty("invalid",invalid.length),duplicateCount};
   continue;
  }
  candles.push(bar);
 }
 if(candles.length<minimumCandles)return {...empty("insufficient",invalid.length),candles,duplicateCount};
 const last=candles[candles.length-1].epoch;
 const newest=candles[candles.length-1];
 if(nowEpoch-(newest.epoch+timeframeSeconds)>timeframeSeconds*maximumAgeIntervals)return {...empty("stale",invalid.length),candles,duplicateCount,boundaryInvalidCount:invalid.length};
 let gapCount=0;
 for(let i=1;i<candles.length;i++){
  const delta=candles[i].epoch-candles[i-1].epoch;
  if(delta<=0)return {...empty("invalid",invalid.length),candles,duplicateCount,boundaryInvalidCount:invalid.length};
  if(delta>timeframeSeconds)gapCount+=Math.max(1,Math.round(delta/timeframeSeconds)-1);
 }
 let segmentStart=candles.length-1;
 while(segmentStart>0&&candles[segmentStart].epoch-candles[segmentStart-1].epoch===timeframeSeconds)segmentStart--;
 const analysisCandles=candles.slice(segmentStart),analysisStart=analysisCandles[0].epoch;
 const interiorInvalidCount=invalid.filter(b=>b.epoch>=candles[0].epoch&&b.epoch>=analysisStart-timeframeSeconds&&b.epoch<=last).length;
 if(interiorInvalidCount)return {...empty("invalid",invalid.length),candles,duplicateCount,boundaryInvalidCount:invalid.length-interiorInvalidCount};
 const boundaryInvalidCount=invalid.length;
 if(analysisCandles.length<minimumCandles)return {candles,analysisCandles,valid:false,reason:"insufficient_contiguous",gapCount,duplicateCount,invalidCount:invalid.length,boundaryInvalidCount};
 return {candles,analysisCandles,valid:true,reason:null,gapCount,duplicateCount,invalidCount:invalid.length,boundaryInvalidCount};
}

/**
 * Returns the first index whose candle timestamp is strictly after the supplied
 * timestamp. Input must already be sorted ascending; binary search keeps repeated
 * paper-resolution checks O(log n) instead of filtering/sorting the full series.
 */
export function firstIndexAfterTimestamp<T extends {candle_at:string}>(bars:readonly T[],timestamp:string):number{
 const target=Date.parse(timestamp);
 if(!Number.isFinite(target))return bars.length;
 let low=0,high=bars.length;
 while(low<high){
  const middle=(low+high)>>>1;
  if(Date.parse(bars[middle].candle_at)<=target)low=middle+1;
  else high=middle;
 }
 return low;
}
