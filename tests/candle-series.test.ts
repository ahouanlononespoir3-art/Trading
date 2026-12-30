import test from "node:test";
import assert from "node:assert/strict";
import { normalizeCandleSeries } from "../src/lib/engine/candle-series";
const bars=(n:number,step=60,start=1_000_020)=>Array.from({length:n},(_,i)=>({epoch:start+i*step,open:100,high:102,low:99,close:101}));
test("accepts session gaps but restricts indicator input to newest continuous segment",()=>{
 const a=bars(60);a.push(...bars(60,60,1_000_020+60*60*24*4));
 const r=normalizeCandleSeries(a,60,a.at(-1)!.epoch+60);
 assert.equal(r.valid,true);assert.equal(r.candles.length,120);assert.equal(r.analysisCandles.length,60);assert.equal(r.gapCount,Math.round((a[60].epoch-a[59].epoch)/60)-1);
});
test("rejects insufficient, stale and too-short continuous histories",()=>{
 assert.equal(normalizeCandleSeries(bars(20),60,bars(20).at(-1)!.epoch+60).reason,"insufficient");
 assert.equal(normalizeCandleSeries(bars(100),60,bars(100).at(-1)!.epoch+600).reason,"stale");
 const a=bars(60);a.push(...bars(60,60,1_000_020+60*60*4));
 assert.equal(normalizeCandleSeries(a,60,a.at(-1)!.epoch+60).reason,"insufficient_contiguous");
});
test("rejects malformed interior OHLC even when enough other bars remain",()=>{
 const a=bars(120);a[50]={...a[50],high:1};
 const r=normalizeCandleSeries(a,60,a.at(-1)!.epoch+60);
 assert.equal(r.valid,false);assert.equal(r.reason,"invalid");assert.equal(r.invalidCount,1);
});
test("ignores malformed boundary rows and reports them",()=>{
 const a=bars(120);a.unshift({epoch:999_960,open:0,high:1,low:0,close:1});
 const r=normalizeCandleSeries(a,60,a.at(-1)!.epoch+60);
 assert.equal(r.valid,true);assert.equal(r.boundaryInvalidCount,1);
});
test("deduplicates identical timestamps but rejects conflicting duplicates",()=>{
 const a=bars(120);a.push({...a[119]});
 const r=normalizeCandleSeries(a,60,a.at(-1)!.epoch+60);
 assert.equal(r.valid,true);assert.equal(r.duplicateCount,1);
 const b=bars(120);b.push({...b[119],close:100.5});
 assert.equal(normalizeCandleSeries(b,60,b.at(-1)!.epoch+60).reason,"invalid");
});
