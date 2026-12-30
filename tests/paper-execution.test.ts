import test from "node:test";
import assert from "node:assert/strict";
import { evaluatePaperPromotion } from "../src/lib/engine/paper-execution";
const strong={trades:40,expectancyR:.18,profitFactor:1.42,maxDrawdownR:4.2,netR:7.2};
test("promotes only mature paper samples that survive adverse 0.20R cost stress",()=>{
 const result=evaluatePaperPromotion({paper:strong,stress:{...strong,expectancyR:.07,profitFactor:1.12,netR:2.8},observedDays:16,dataQualityPass:true});
 assert.equal(result.promote,true);assert.equal(result.suspend,false);assert.equal(result.executionModelPass,true);
});
test("blocks immature paper samples even when historic metrics are strong",()=>{
 const result=evaluatePaperPromotion({paper:strong,stress:strong,observedDays:8,dataQualityPass:true});
 assert.equal(result.promote,false);assert.equal(result.mature,false);
});
test("suspends mature samples that fail the adverse execution cost model",()=>{
 const result=evaluatePaperPromotion({paper:strong,stress:{...strong,expectancyR:-.02,netR:-.8},observedDays:20,dataQualityPass:true});
 assert.equal(result.promote,false);assert.equal(result.suspend,true);assert.equal(result.executionModelPass,false);
});
test("blocks and suspends when paper data quality fails",()=>{
 const result=evaluatePaperPromotion({paper:strong,stress:strong,observedDays:20,dataQualityPass:false});
 assert.equal(result.promote,false);assert.equal(result.suspend,true);
});
