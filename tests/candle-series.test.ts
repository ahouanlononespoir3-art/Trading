import test from "node:test";
import assert from "node:assert/strict";
import { normalizeCandleSeries } from "../src/lib/engine/candle-series";
const bars=(n:number,step=60)=>Array.from({length:n},(_,i)=>({epoch:1_000_000+i*step,open:100,high:102,low:99,close:101}));
test("accepts valid candles across session gaps and reports gaps",()=>{const a=bars(60);a.push(...bars(60).map(b=>({...b,epoch:b.epoch+60*60*4})));const r=normalizeCandleSeries(a,60,a.at(-1)!.epoch+60);assert.equal(r.valid,true);assert.equal(r.candles.length,120);assert.equal(r.gapCount,179);});
test("rejects insufficient and stale histories",()=>{assert.equal(normalizeCandleSeries(bars(20),60,bars(20).at(-1)!.epoch+60).reason,"insufficient");assert.equal(normalizeCandleSeries(bars(100),60,bars(100).at(-1)!.epoch+600).reason,"stale");});
test("deduplicates timestamps and filters malformed OHLC",()=>{const a=bars(100);a.push({...a[99]});const r=normalizeCandleSeries(a,60,a.at(-1)!.epoch+60);assert.equal(r.valid,true);assert.equal(r.duplicateCount,1);const b=bars(100);b[50]={...b[50],high:1};assert.equal(normalizeCandleSeries(b,60,b.at(-1)!.epoch+60).reason,"insufficient");});
