export type CandleBar = { epoch: number; open: number; high: number; low: number; close: number };
export type CandleSeriesResult = { candles: CandleBar[]; valid: boolean; reason: "insufficient" | "stale" | "invalid" | null; gapCount: number; duplicateCount: number };
/** Validate bars while treating absent wall-clock intervals as possible market-session closures. */
export function normalizeCandleSeries(input: CandleBar[], timeframeSeconds: number, nowEpoch: number, minimumCandles = 100, maximumAgeIntervals = 2): CandleSeriesResult {
 if (!Array.isArray(input) || !Number.isSafeInteger(timeframeSeconds) || timeframeSeconds <= 0 || !Number.isFinite(nowEpoch) || minimumCandles < 1 || maximumAgeIntervals < 0) return { candles: [], valid: false, reason: "invalid", gapCount: 0, duplicateCount: 0 };
 const validBar = (b: CandleBar) => Number.isSafeInteger(b.epoch) && b.epoch > 0 && b.epoch % timeframeSeconds === 0 && [b.open,b.high,b.low,b.close].every(Number.isFinite) && b.open > 0 && b.close > 0 && b.low > 0 && b.high >= Math.max(b.open,b.close,b.low) && b.low <= Math.min(b.open,b.close,b.high) && b.epoch + timeframeSeconds <= nowEpoch + 1;
 const sorted = input.filter(validBar).slice().sort((a,b)=>a.epoch-b.epoch), candles:CandleBar[]=[]; let duplicateCount=0;
 for (const bar of sorted) { if (candles.length && candles[candles.length-1].epoch===bar.epoch) { duplicateCount++; continue; } candles.push(bar); }
 if (candles.length < minimumCandles) return { candles, valid:false, reason:"insufficient", gapCount:0, duplicateCount };
 const last=candles[candles.length-1]; if (nowEpoch-(last.epoch+timeframeSeconds)>timeframeSeconds*maximumAgeIntervals) return { candles, valid:false, reason:"stale", gapCount:0, duplicateCount };
 let gapCount=0; for(let i=1;i<candles.length;i++){const delta=candles[i].epoch-candles[i-1].epoch;if(delta<=0)return {candles,valid:false,reason:"invalid",gapCount,duplicateCount};if(delta>timeframeSeconds)gapCount+=Math.max(1,Math.round(delta/timeframeSeconds)-1);}
 return { candles, valid:true, reason:null, gapCount, duplicateCount };
}
