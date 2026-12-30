import test from "node:test";
import assert from "node:assert/strict";
import { discoverStrategies, generateLatestDiscoverySignal } from "../src/lib/engine/strategy-discovery";

function candles(count=900) {
  let close=100;
  return Array.from({length:count},(_,i)=>{
    const drift=Math.sin(i/37)*0.018+Math.sin(i/9)*0.006+(i%180<90?0.0007:-0.0005);
    const open=close; close=Math.max(1,close*(1+drift));
    return {epoch:1700000040+i*60,open,high:Math.max(open,close)*1.0015,low:Math.min(open,close)*0.9985,close};
  });
}
test("strategy discovery rejects insufficient and malformed histories",()=>{
  assert.equal(discoverStrategies({symbol:"R_100",timeframeSeconds:60,candles:candles(100)}).status,"INSUFFICIENT_DATA");
  const malformed=candles(); malformed[100].low=malformed[100].high+1;
  assert.equal(discoverStrategies({symbol:"R_100",timeframeSeconds:60,candles:malformed}).status,"INSUFFICIENT_DATA");
});
test("strategy discovery evaluates a deterministic rule library with chronological partitions",()=>{
  const input={symbol:"R_100",timeframeSeconds:60,candles:candles()};
  const a=discoverStrategies(input), b=discoverStrategies(input);
  assert.equal(a.status,"COMPLETED");
  assert.equal(a.candidatesEvaluated,30);
  assert.deepEqual(a.split,{discoveryCandles:540,validationCandles:180,holdoutCandles:180});
  assert.deepEqual(a.leaderboard,b.leaderboard);
  assert.ok(a.leaderboard.length<=5);
  assert.ok(a.selected===null||a.selected.approved===true);
  assert.ok(a.leaderboard.every(v=>v.holdout.trades>=0&&Number.isFinite(v.holdout.netR)));
});
test("final holdout prices cannot change discovery or validation selection",()=>{
  const original=candles(), altered=candles();
  for(let i=720;i<altered.length;i++){
    altered[i].open*=1.08; altered[i].high*=1.08; altered[i].low*=1.08; altered[i].close*=1.08;
  }
  const a=discoverStrategies({symbol:"R_100",timeframeSeconds:60,candles:original});
  const b=discoverStrategies({symbol:"R_100",timeframeSeconds:60,candles:altered});
  assert.equal(a.leaderboard[0]?.id,b.leaderboard[0]?.id);
  assert.deepEqual(a.leaderboard[0]?.validation,b.leaderboard[0]?.validation);
});
test("short session closures remain usable by strategy discovery",()=>{
  const history=candles();
  for(let i=500;i<history.length;i++)history[i].epoch+=2*60*60;
  assert.equal(discoverStrategies({symbol:"EURUSD",timeframeSeconds:60,candles:history}).status,"COMPLETED");
  const unordered=candles(); unordered[500].epoch=unordered[499].epoch;
  assert.equal(discoverStrategies({symbol:"EURUSD",timeframeSeconds:60,candles:unordered}).status,"INSUFFICIENT_DATA");
});

test("invalid costs and minimum trade requirements are rejected",()=>{
  const history=candles();
  assert.equal(discoverStrategies({symbol:"R_100",timeframeSeconds:60,candles:history,costR:-1}).status,"INVALID_INPUT");
  assert.equal(discoverStrategies({symbol:"R_100",timeframeSeconds:60,candles:history,minimumTrades:0}).status,"INVALID_INPUT");
});

test("rejects discontinuous OHLC history instead of bridging missing bars", () => {
  const history = candles(500);
  for (let i = 250; i < history.length; i++) history[i] = { ...history[i], epoch: history[i].epoch + 4 * 86400 };
  const result = discoverStrategies({ symbol: "R_75", timeframeSeconds: 60, candles: history });
  assert.equal(result.status, "INSUFFICIENT_DATA");
});


test("validated strategy variants generate a next-bar-open candidate without lookahead",()=>{
 const history=Array.from({length:401},(_,i)=>{const open=100+i*.1;return {epoch:900000+i*900,open,high:open+.05,low:open-.02,close:open+.08};});
 const signal=generateLatestDiscoverySignal({family:"BREAKOUT",parameters:{lookback:10,rewardRisk:2,stopAtr:1.5,holdBars:12},candles:history,timeframeSeconds:900});
 assert.ok(signal);
 assert.equal(signal?.direction,"long");
 assert.equal(signal?.entry,history[400].open);
 assert.equal(signal?.candleAt,history[399].epoch);
 assert.ok(signal!.stopLoss<signal!.entry&&signal!.takeProfit>signal!.entry);
});
