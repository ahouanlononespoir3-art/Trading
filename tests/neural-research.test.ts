import test from "node:test";
import assert from "node:assert/strict";
import { runNeuralResearch } from "../src/lib/engine/neural-research";

function candles(count=520) {
 return Array.from({length:count},(_,i)=>{
  const close=100+i*.018+Math.sin(i/4)*.22+Math.sin(i/17)*.1;
  const previous=i?100+(i-1)*.018+Math.sin((i-1)/4)*.22+Math.sin((i-1)/17)*.1:close;
  return {epoch:1700000040+i*60,open:previous,high:Math.max(previous,close)+.06,low:Math.min(previous,close)-.06,close};
 });
}
test("neural research refuses insufficient history",()=>{
 const result=runNeuralResearch(candles(100));
 assert.equal(result.status,"INSUFFICIENT_DATA");
 assert.equal(result.approvedForResearch,false);
});
test("neural research trains an MLP and reports untouched chronological test metrics",()=>{
 const result=runNeuralResearch(candles());
 assert.equal(result.status,"COMPLETED");
 assert.deepEqual(result.architecture,[6,16,12,8,1]);
 assert.ok(result.trainSamples>=120&&result.validationSamples>=40&&result.testSamples>=40);
 assert.ok(result.brierScore!==null&&result.brierScore>=0&&result.brierScore<=1);
 assert.equal(result.hiddenNeuronActivations?.length,16);
 assert.ok(result.hiddenNeuronActivations?.every(Number.isFinite));
 assert.deepEqual(result.layerActivations?.map(layer=>layer.length),[6,16,12,8,1]);
 assert.ok(result.layerActivations?.flat().every(Number.isFinite));
 assert.deepEqual(result.layerParameters?.map(layer=>[layer.weights.length,layer.weights[0].length]),[[16,6],[12,16],[8,12],[1,8]]);
 assert.ok(result.layerParameters?.every(layer=>layer.biases.every(Number.isFinite)&&layer.weights.flat().every(Number.isFinite)));
 assert.equal(result.approvedForResearch,(result.relativeBrierImprovementPercent??-Infinity)>=2);
});
test("neural inspector activations use the newest closed candle",()=>{
 const first=runNeuralResearch(candles());
 const changed=candles();
 changed[changed.length-1].close+=.12;
 changed[changed.length-1].high=Math.max(changed[changed.length-1].high,changed[changed.length-1].close);
 const second=runNeuralResearch(changed);
 assert.deepEqual(first.architecture,[6,16,12,8,1]);
 assert.notDeepEqual(second.layerActivations?.[0],first.layerActivations?.[0]);
});
test("neural research rejects non-finite derived features",()=>{
 const extreme=candles();
 extreme[40].close=1e308; extreme[40].high=1e308; extreme[40].open=1e-308; extreme[40].low=1e-308;
 assert.equal(runNeuralResearch(extreme).status,"INSUFFICIENT_DATA");
});
test("neural research rejects malformed candles and duplicate timestamps",()=>{
 const malformed=candles();malformed[80].low=999;
 assert.equal(runNeuralResearch(malformed).status,"INSUFFICIENT_DATA");
 const duplicate=candles();duplicate[90].epoch=duplicate[89].epoch;
 assert.equal(runNeuralResearch(duplicate).status,"INSUFFICIENT_DATA");
});
