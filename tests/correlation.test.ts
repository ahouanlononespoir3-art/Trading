import test from "node:test";
import assert from "node:assert/strict";
import { analyzeMarketCorrelations } from "../src/lib/engine/correlation";
import type { MarketCandle } from "../src/lib/engine/types";

const series=(symbol:string,closes:number[])=>({symbol,candles:closes.map((close,i)=>({epoch:i*60,open:close,high:close,low:close,close})) as MarketCandle[]});

test("correlation detects perfectly aligned return series",()=>{
 const r=analyzeMarketCorrelations({series:[series("A",[100,101,99,103,102,105]),series("B",[50,50.5,49.5,51.5,51,52.5])] ,minObservations:3});
 assert.equal(r.status,"READY"); assert.equal(r.pairs[0].status,"VALID");
 assert.ok(Math.abs((r.pairs[0].correlation??0)-1)<1e-10);
 assert.equal(r.highlyCorrelatedPairs.length,1);
});
test("correlation aligns only matching timestamps and flags insufficient samples",()=>{
 const a=series("A",[100,101,102,103,104]);
 const b=series("B",[100,99,98,97,96]);
 b.candles=b.candles.filter(c=>c.epoch!==120);
 const r=analyzeMarketCorrelations({series:[a,b],minObservations:4});
 assert.equal(r.pairs[0].status,"INSUFFICIENT_DATA");
 assert.equal(r.pairs[0].observations,2);
});
test("correlation handles constant returns without NaN",()=>{
 const r=analyzeMarketCorrelations({series:[series("A",[10,10,10,10,10]),series("B",[1,2,3,4,5])],minObservations:3});
 assert.equal(r.pairs[0].status,"CONSTANT_SERIES"); assert.equal(r.pairs[0].correlation,null);
});
test("correlation rejects duplicate symbols, invalid prices and invalid thresholds",()=>{
 assert.equal(analyzeMarketCorrelations({series:[series("A",[1,2,3]),series("A",[2,3,4])]}).status,"INVALID_INPUT");
 assert.equal(analyzeMarketCorrelations({series:[series("A",[1,0,3]),series("B",[1,2,3])]}).status,"INVALID_INPUT");
 assert.equal(analyzeMarketCorrelations({series:[],highCorrelationThreshold:0}).status,"INVALID_INPUT");
});
