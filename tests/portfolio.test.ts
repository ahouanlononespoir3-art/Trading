import test from "node:test";
import assert from "node:assert/strict";
import { buildPortfolioBacktest } from "../src/lib/engine/portfolio";

function trade(id:string, entryEpoch:number, exitEpoch:number|null, resultR:number|null, outcome:"TP_HIT"|"SL_HIT"|"OPEN"="TP_HIT") {
 return {id,strategyId:"ema-pullback" as const,direction:"BUY" as const,entryEpoch,validUntil:entryEpoch+600,outcome,grossResultR:resultR,costR:resultR===null?0:0.1,resultR:resultR===null?null:resultR-0.1,exitEpoch};
}
test("portfolio prevents overlapping strategies/timeframes on one symbol",()=>{
 const r=buildPortfolioBacktest({runs:[{symbol:"R_100",timeframeSeconds:60,trades:[trade("a",1000,1300,2)]},{symbol:"R_100",timeframeSeconds:900,trades:[trade("b",1100,1400,1)]}]});
 assert.equal(r.acceptedTrades.length,1);assert.equal(r.rejectedSymbolConflict,1);assert.equal(r.acceptedTrades[0].trade.id,"a");
});
test("portfolio enforces global concurrency across symbols",()=>{
 const r=buildPortfolioBacktest({maxConcurrentPositions:2,runs:[
 {symbol:"R_100",timeframeSeconds:60,trades:[trade("a",1000,1300,2)]},
 {symbol:"R_75",timeframeSeconds:60,trades:[trade("b",1000,1200,1)]},
 {symbol:"R_50",timeframeSeconds:60,trades:[trade("c",1100,1400,1)]}]});
 assert.equal(r.acceptedTrades.length,2);assert.equal(r.rejectedCapacity,1);
});
test("portfolio releases exited positions and calculates net R after costs",()=>{
 const r=buildPortfolioBacktest({runs:[
 {symbol:"R_100",timeframeSeconds:60,trades:[trade("a",1000,1100,2)]},
 {symbol:"R_100",timeframeSeconds:900,trades:[trade("b",1101,1200,-1,"SL_HIT")]}]});
 assert.equal(r.acceptedTrades.length,2);assert.equal(r.decided,2);assert.ok(Math.abs(r.netR-0.8)<1e-9);
 assert.ok(Math.abs(r.costsR-0.2)<1e-9);assert.ok(r.expectancyR !== null && Math.abs(r.expectancyR-0.4)<1e-9);assert.equal(r.winRatePercent,50);
});
test("unresolved trades reserve exposure but are excluded from performance",()=>{
 const r=buildPortfolioBacktest({runs:[
 {symbol:"R_100",timeframeSeconds:60,trades:[trade("open",1000,null,null,"OPEN")]},
 {symbol:"R_100",timeframeSeconds:900,trades:[trade("later",1100,1200,1)]}]});
 assert.equal(r.unresolved,1);assert.equal(r.decided,0);assert.equal(r.rejectedSymbolConflict,1);assert.equal(r.winRatePercent,null);
});
test("portfolio rejects duplicate and invalid trade records",()=>{
 const a=trade("same",1000,1100,1), bad={...trade("bad",1200,1300,1),costR:-1};
 const r=buildPortfolioBacktest({runs:[{symbol:"R_100",timeframeSeconds:60,trades:[a,a,bad]}]});
 assert.equal(r.acceptedTrades.length,1);assert.equal(r.rejectedDuplicate,1);assert.equal(r.rejectedInvalid,1);
});
