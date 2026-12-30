import test from "node:test";
import assert from "node:assert/strict";
import { normalizeCandleSeries,firstIndexAfterTimestamp } from "../src/lib/engine/candle-series";
const bars=(n:number,step=60,start=1_000_020)=>Array.from({length:n},(_,i)=>({epoch:start+i*step,open:100,high:102,low:99,close:101}));
test("isolates indicator input after a multi-day data gap",()=>{
 const a=bars(60);a.push(...bars(60,60,1_000_020+60*60*24*4));
 const r=normalizeCandleSeries(a,60,a.at(-1)!.epoch+60,60);
 assert.equal(r.valid,true);assert.equal(r.candles.length,120);assert.equal(r.analysisCandles.length,60);assert.equal(r.gapCount,Math.round((a[60].epoch-a[59].epoch)/60)-1);
});
test("does not bridge a short market-session gap",()=>{
 const a=bars(120);for(let i=60;i<a.length;i++)a[i].epoch+=2*60*60;
 const r=normalizeCandleSeries(a,60,a.at(-1)!.epoch+60,60);
 assert.equal(r.valid,true);assert.equal(r.analysisCandles.length,60);assert.ok(r.gapCount>0);
});
test("rejects insufficient, stale and too-short continuous histories",()=>{
 assert.equal(normalizeCandleSeries(bars(20),60,bars(20).at(-1)!.epoch+60).reason,"insufficient");
 assert.equal(normalizeCandleSeries(bars(100),60,bars(100).at(-1)!.epoch+600).reason,"stale");
 const a=bars(60);a.push(...bars(60,60,1_000_020+60*60*24*4));
 assert.equal(normalizeCandleSeries(a,60,a.at(-1)!.epoch+60).reason,"insufficient_contiguous");
});
test("rejects malformed interior OHLC even when enough other bars remain",()=>{
 const a=bars(120);a[50]={...a[50],high:1};
 const r=normalizeCandleSeries(a,60,a.at(-1)!.epoch+60,60);
 assert.equal(r.valid,false);assert.equal(r.reason,"invalid");assert.equal(r.invalidCount,1);
});
test("ignores malformed candles isolated in an older segment",()=>{
 const a=bars(120);a[10]={...a[10],high:1};
 for(let i=60;i<a.length;i++)a[i].epoch+=4*86400;
 const r=normalizeCandleSeries(a,60,a.at(-1)!.epoch+60,60);
 assert.equal(r.valid,true);assert.equal(r.analysisCandles.length,60);assert.equal(r.boundaryInvalidCount,1);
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

test("finds the first future candle in a sorted series with binary search",()=>{
 const series=[1000,1060,1120,1180,1240].map(epoch=>({candle_at:new Date(epoch*1000).toISOString()}));
 assert.equal(firstIndexAfterTimestamp(series,new Date(1060*1000).toISOString()),2);
 assert.equal(firstIndexAfterTimestamp(series,new Date(900*1000).toISOString()),0);
 assert.equal(firstIndexAfterTimestamp(series,new Date(1300*1000).toISOString()),series.length);
 assert.equal(firstIndexAfterTimestamp(series,"invalid"),series.length);
});

test("rejects future-dated candles instead of filtering them as open",()=>{
 const a=bars(120);a.push({...a.at(-1)!,epoch:a.at(-1)!.epoch+120});
 const r=normalizeCandleSeries(a,60,a.at(-2)!.epoch+60);
 assert.equal(r.valid,false);assert.equal(r.reason,"invalid");
});
