import test from "node:test";
import assert from "node:assert/strict";
import { replayPaperCandidates } from "../src/lib/engine/paper-replay";
import type { CandidateSignal, MarketCandle } from "../src/lib/engine/types";

const candidate=(overrides:Partial<CandidateSignal>={}):CandidateSignal=>({
 id:"c1",symbol:"R_100",displayName:"Volatility 100",strategyId:"ema-pullback",direction:"BUY",
 entry:100,stopLoss:98,takeProfit:104,riskDistance:2,createdAt:100,validUntil:500,
 timeframeSeconds:60,rationale:[],status:"CANDIDATE_ONLY",validation:"NOT_BACKTESTED",...overrides
});
const candle=(epoch:number,open:number,high:number,low:number,close:number):MarketCandle=>({epoch,open,high,low,close});

test("paper replay fills after signal and closes at target with costs",()=>{
 const result=replayPaperCandidates({candidates:[candidate()],candles:[candle(100,100,101,99,100),candle(160,100,101,99.5,100),candle(220,100,104.5,99.5,104)],costsR:.1});
 assert.equal(result.status,"COMPLETED"); assert.equal(result.trades[0].exitReason,"TAKE_PROFIT");
 assert.equal(result.trades[0].grossR,2); assert.equal(result.trades[0].netR,1.9);\n assert.equal(result.trades[0].entryEpoch,160); assert.equal(result.trades[0].exitEpoch,220);
});
test("paper replay conservatively counts stop first when stop and target share a candle",()=>{
 const result=replayPaperCandidates({candidates:[candidate()],candles:[candle(160,100,105,97,101)]});
 assert.equal(result.trades[0].exitReason,"STOP_LOSS"); assert.equal(result.trades[0].netR,-1);
});
test("paper replay does not fill before signal time and reports pending entries",()=>{
 const result=replayPaperCandidates({candidates:[candidate()],candles:[candle(90,100,105,95,102)]});
 assert.equal(result.trades.length,0); assert.equal(result.pending.length,1);
});
test("paper replay handles short trades and adverse gaps",()=>{
 const result=replayPaperCandidates({candidates:[candidate({direction:"SELL",entry:100,stopLoss:102,takeProfit:96,riskDistance:2})],candles:[candle(160,103,104,99,103)]});
 assert.equal(result.trades[0].exitReason,"STOP_LOSS"); assert.equal(result.trades[0].exit,103);
 assert.equal(result.trades[0].grossR,-1.5);
});
test("paper replay rejects malformed OHLC and candidate levels",()=>{
 const bad=replayPaperCandidates({candidates:[candidate()],candles:[candle(160,100,99,101,100)]});
 assert.equal(bad.status,"INVALID_INPUT");
 const invalid=replayPaperCandidates({candidates:[candidate({takeProfit:97})],candles:[candle(160,100,101,99,100)]});
 assert.equal(invalid.status,"NO_MATCHED_TRADES"); assert.equal(invalid.rejected.length,1);
});

test("paper replay does not credit a target touched only on the entry candle",()=>{
 const result=replayPaperCandidates({candidates:[candidate()],candles:[candle(160,100,105,99,104),candle(220,103,103.5,100,103)]});
 assert.equal(result.trades.length,0);
 assert.equal(result.pending.length,1);
});
