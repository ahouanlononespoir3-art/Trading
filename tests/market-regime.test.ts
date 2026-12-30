import test from "node:test";
import assert from "node:assert/strict";
import { classifyMarketRegime } from "../src/lib/engine/market-regime";
function series(n:number,kind:"trend"|"range"|"volatile"="trend") {
 return Array.from({length:n},(_,i)=>{
  const close=kind==="trend"?100+i*.08:kind==="range"?100+Math.sin(i*1.4)*.12:100+Math.sin(i*2.1)*1.3;
  const prev=i? (kind==="trend"?100+(i-1)*.08:kind==="range"?100+Math.sin((i-1)*1.4)*.12:100+Math.sin((i-1)*2.1)*1.3):close;
  return {epoch:1700000040+i*60,open:prev,high:Math.max(prev,close)+.03,low:Math.min(prev,close)-.03,close};
 });
}
test("regime classifier identifies directional trend",()=>assert.equal(classifyMarketRegime(series(100,"trend")).label,"TREND_UP"));
test("regime classifier identifies low-efficiency range",()=>assert.equal(classifyMarketRegime(series(100,"range")).label,"RANGE"));
test("regime classifier identifies elevated volatility",()=>assert.equal(classifyMarketRegime(series(100,"volatile")).label,"HIGH_VOLATILITY"));
test("regime classifier refuses insufficient or malformed history",()=>{
 assert.equal(classifyMarketRegime(series(10)).label,"INSUFFICIENT_DATA");
 const bad=series(100);bad[70].high=-1;
 assert.equal(classifyMarketRegime(bad).label,"INSUFFICIENT_DATA");
});

test("does not classify a regime across a candle gap", () => {
  const candles = series(80);
  for (let i = 50; i < candles.length; i++) candles[i] = { ...candles[i], epoch: candles[i].epoch + 4 * 86400 };
  const result = classifyMarketRegime(candles, 50);
  assert.equal(result.label, "INSUFFICIENT_DATA");
  assert.match(result.explanation[0], /Série discontinue/);
});
