import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { discoverStrategies, generateLatestDiscoverySignal, type DiscoveryFamily } from "../../../src/lib/engine/strategy-discovery.ts";
import { classifyMarketRegime } from "../../../src/lib/engine/market-regime.ts";
import { normalizeCandleSeries } from "../../../src/lib/engine/candle-series.ts";
type Engine="DERIV"|"QUANT_1";
type SeriesRow={symbol:string;timeframe:string;candle_at:string;open:number|string;high:number|string;low:number|string;close:number|string};
type Strategy={id:string;strategy_key:string;family:string;version:number;status:string;parameters:Record<string,unknown>};
const ENGINES:{engine:Engine;table:string;keyField:string;runTable:string}[]=[
 {engine:"DERIV",table:"deriv_strategy_candidates",keyField:"strategy",runTable:"deriv_scan_runs"},
 {engine:"QUANT_1",table:"quant1_research_candidates",keyField:"strategy_key",runTable:"autonomous_research_runs"}
];
const timeframeSeconds:Record<string,number>={M15:900,H1:3600};
const clean=(value:string)=>value.toLowerCase().replace(/[^a-z0-9_]+/g,"_").replace(/^_+|_+$/g,"").slice(0,90);
const allowedRegime=(family:string,direction:"long"|"short",regime:string)=>{
 if(family==="RSI_REVERSAL")return regime==="RANGE";
 if(family==="EMA_TREND"||family==="BREAKOUT")return direction==="long"?regime==="TREND_UP":regime==="TREND_DOWN";
 return false;
};
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return Response.json({error:"POST requis"},{status:405});
 const base=Deno.env.get("SUPABASE_URL")||"",key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!base||!key)return Response.json({error:"Configuration absente"},{status:500});
 const headers={apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"};
 const auth=await fetch(base+"/rest/v1/rpc/verify_deriv_worker_secret",{method:"POST",headers,body:JSON.stringify({candidate:req.headers.get("x-worker-secret")||""})});
 if(!auth.ok||await auth.json()!==true)return Response.json({error:"Non autorisé"},{status:401});
 const rest=async(path:string,init:RequestInit={})=>{
  const response=await fetch(base+"/rest/v1/"+path,{...init,headers:{...headers,...(init.headers||{})},cache:"no-store"});
  const body=await response.text();if(!response.ok)throw new Error("DB "+response.status+" "+body.slice(0,220));return body?JSON.parse(body):null;
 };
 const seriesRows=await rest("rpc/get_variant_lab_market_series",{method:"POST",body:JSON.stringify({p_symbol_limit:12})}) as SeriesRow[];
 const grouped=new Map<string,SeriesRow[]>();
 for(const row of seriesRows){const key=row.symbol+"|"+row.timeframe;const list=grouped.get(key)||[];list.push(row);grouped.set(key,list);}
 const runIds:Record<Engine,string|null>={DERIV:null,QUANT_1:null};
 const derivRuns=await rest("deriv_scan_runs?select=id&status=eq.completed&order=started_at.desc&limit=1") as {id:string}[];
 const quantRuns=await rest("autonomous_research_runs?engine_id=eq.QUANT_1&status=eq.completed&select=id&order=started_at.desc&limit=1") as {id:string}[];
 runIds.DERIV=derivRuns[0]?.id||null;runIds.QUANT_1=quantRuns[0]?.id||null;
 const runId=crypto.randomUUID(),now=Date.now(),results:any[]=[];
 await rest("autonomous_strategy_variant_runs?created_at=lt."+encodeURIComponent(new Date(now-180*24*60*60*1000).toISOString()),{method:"DELETE",headers:{Prefer:"return=minimal"}});
 for(const source of ENGINES){
  let createdStrategies=0,variantRecords=0,candidatesCreated=0,staleSeries=0,errors=0;
  const lastRuns=await rest("autonomous_strategy_variant_runs?engine_id=eq."+source.engine+"&select=symbol,timeframe,created_at&order=created_at.desc&limit=5000") as {symbol:string;timeframe:string;created_at:string}[];
  const lastVariantRun=new Map<string,number>();
  for(const item of lastRuns){const k=item.symbol+"|"+item.timeframe;if(!lastVariantRun.has(k))lastVariantRun.set(k,Date.parse(item.created_at));}
  let strategies=await rest("autonomous_strategies?engine_id=eq."+source.engine+"&select=id,strategy_key,family,version,status,parameters&limit=2000") as Strategy[];
  const latestCandidateRows=await rest(source.table+"?select="+source.keyField+",symbol,timeframe,candle_at&order=candle_at.desc&limit=10000") as Record<string,unknown>[];
  const latestCandidates=new Map<string,number>();
  for(const row of latestCandidateRows){const k=String(row[source.keyField]||"")+"|"+String(row.symbol)+"|"+String(row.timeframe);const at=Date.parse(String(row.candle_at||""));if(Number.isFinite(at)&&!latestCandidates.has(k))latestCandidates.set(k,at);}
  const pending:any[]=[];
  for(const [seriesKey,rows] of grouped){
   try{
    const first=rows[0],seconds=timeframeSeconds[first.timeframe];if(!seconds)continue;
    const rawCandles=rows.map(row=>({epoch:Math.floor(Date.parse(row.candle_at)/1000),open:Number(row.open),high:Number(row.high),low:Number(row.low),close:Number(row.close)})).sort((a,b)=>a.epoch-b.epoch);
    const normalized=normalizeCandleSeries(rawCandles,seconds,Math.floor(now/1000),400,2);
    if(!normalized.valid||normalized.analysisCandles.length<400){staleSeries++;continue;}
    const candles=normalized.analysisCandles;
    const regime=classifyMarketRegime(candles,50);
    const lastDiscovery=lastVariantRun.get(seriesKey)||0;
    if(now-lastDiscovery>24*60*60*1000){
     const discovery=discoverStrategies({symbol:first.symbol,timeframeSeconds:seconds,candles,costR:.04,minimumTrades:8});
     const leaderboard=discovery.leaderboard||[];
     if(leaderboard.length){
      const records=leaderboard.map(variant=>({engine_id:source.engine,run_id:runId,symbol:first.symbol,timeframe:first.timeframe,
       variant_id:variant.id,family:variant.family,parameters:variant.parameters,discovery_metrics:variant.discovery,
       validation_metrics:{...variant.validation,walkForward:variant.walkForward},holdout_metrics:variant.holdout,stressed_holdout_metrics:variant.stressedHoldout,
       approved:variant.approved,selected:discovery.selected?.id===variant.id,rejection_reasons:variant.rejectionReasons}));
      await rest("autonomous_strategy_variant_runs",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify(records)});
      variantRecords+=records.length;
     }else{
      await rest("autonomous_strategy_variant_runs",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify([{engine_id:source.engine,run_id:runId,symbol:first.symbol,timeframe:first.timeframe,
       variant_id:"NO_APPROVED_VARIANT",family:"NONE",parameters:{},discovery_metrics:{candidatesEvaluated:discovery.candidatesEvaluated},
       validation_metrics:{},holdout_metrics:{},stressed_holdout_metrics:{},approved:false,selected:false,
       rejection_reasons:["Aucune variante n'a franchi les validations chronologiques et le test final stressé."]}])});
      variantRecords++;
     }
     if(discovery.selected?.approved){
      const selected=discovery.selected;
      const existingForSeries=strategies.filter(s=>s.parameters?.variant_lab===true&&s.parameters?.symbol===first.symbol&&s.parameters?.timeframe===first.timeframe&&["discovered","paper","active"].includes(s.status));
      if(!existingForSeries.length){
       const prior=strategies.filter(s=>s.parameters?.variant_lab===true&&s.parameters?.symbol===first.symbol&&s.parameters?.timeframe===first.timeframe);
       const nextVersion=prior.reduce((max,s)=>Math.max(max,Number(s.version||0)),0)+1;
       const baseKey=clean("auto_"+first.symbol+"_"+first.timeframe+"_"+selected.id);
       const strategyKey=nextVersion>1?clean(baseKey+"_v"+nextVersion):baseKey;
       const parameters={...selected.parameters,symbol:first.symbol,timeframe:first.timeframe,variant_id:selected.id,variant_lab:true};
       const inserted=await rest("autonomous_strategies",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify([{
        engine_id:source.engine,strategy_key:strategyKey,family:selected.family,version:nextVersion,parameters,status:"discovered",
        discovery_metrics:selected.discovery,validation_metrics:{...selected.validation,walkForward:selected.walkForward},holdout_metrics:selected.holdout,stress_metrics:selected.stressedHoldout,
        rejection_reasons:[],approval_evidence:{source:"autonomous_variant_lab",symbol:first.symbol,timeframe:first.timeframe,
         selected_variant:selected.id,split:discovery.split,costR:discovery.costR,stressedCostR:discovery.stressedCostR,
         limitations:discovery.limitations,walk_forward:selected.walkForward,holdout_approved:true,promotion_blockers:["Paper trading prospectif : 30 trades et 14 jours minimum","Stress de coûts virtuels à 0,20R et validation par régime requis"]}
       }])});
       if(inserted?.[0]){strategies.push(inserted[0] as Strategy);createdStrategies++;}
      }
     }
     lastVariantRun.set(seriesKey,now);
    }
    if(regime.confidence<0.5||["HIGH_VOLATILITY","TRANSITION","INSUFFICIENT_DATA"].includes(regime.label))continue;
    for(const strategy of strategies.filter(s=>s.parameters?.variant_lab===true&&s.parameters?.symbol===first.symbol&&s.parameters?.timeframe===first.timeframe&&["discovered","paper","active"].includes(s.status))){
     const family=strategy.family as DiscoveryFamily;
     if(!["EMA_TREND","RSI_REVERSAL","BREAKOUT"].includes(family))continue;
     const signal=generateLatestDiscoverySignal({family,parameters:strategy.parameters as Record<string,number|string>,candles,timeframeSeconds:seconds});
     if(!signal||!allowedRegime(family,signal.direction,regime.label))continue;
     const candidateKey=strategy.strategy_key+"|"+first.symbol+"|"+first.timeframe;
     if((latestCandidates.get(candidateKey)||0)>=signal.candleAt*1000)continue;
     if(!runIds[source.engine])continue;
     const baseCandidate={symbol:first.symbol,market_name:first.symbol,timeframe:first.timeframe,direction:signal.direction,
      entry:signal.entry,stop_loss:signal.stopLoss,take_profit:signal.takeProfit,candle_at:new Date(signal.candleAt*1000).toISOString(),
      rationale:["Variante validée par découverte chronologique et holdout stressé : "+String(strategy.parameters.variant_id),
       "Famille : "+family,"Régime : "+regime.label+" · confiance "+(regime.confidence*100).toFixed(0)+"%",
       "Entrée simulée à l'ouverture suivante ; SL ATR et TP selon ratio risque/rendement.",
       "Candidat de simulation uniquement ; aucun ordre réel."],
      market_regime:regime.label,regime_confidence:regime.confidence,
      regime_metrics:{realizedVolatilityPercent:regime.realizedVolatilityPercent,directionalEfficiency:regime.directionalEfficiency,
       trendStrengthPercent:regime.trendStrengthPercent,atrPercent:regime.atrPercent,observations:regime.observations}};
     if(source.engine==="DERIV")pending.push({...baseCandidate,scan_id:runIds.DERIV,strategy:strategy.strategy_key,status:"CANDIDATE_ONLY"});
     else pending.push({...baseCandidate,research_run_id:runIds.QUANT_1,engine_id:"QUANT_1",strategy_key:strategy.strategy_key,status:"RESEARCH_ONLY"});
     latestCandidates.set(candidateKey,signal.candleAt*1000);
    }
   }catch(error){errors++;results.push({engine:source.engine,series:seriesKey,error:String(error).slice(0,180)});}
  }
  if(pending.length){await rest(source.table,{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify(pending)});candidatesCreated=pending.length;}
  results.push({engine:source.engine,series:grouped.size,variant_records:variantRecords,strategies_created:createdStrategies,candidates_created:candidatesCreated,stale_series:staleSeries,errors});
 }
 return Response.json({status:results.some(x=>x.errors>0)?"partial":"completed",run_id:runId,results,live_orders:false,
  note:"Les variantes approuvées par découverte/validation/holdout sont intégrées comme stratégies découvertes. Elles doivent encore réussir leur paper trading prospectif et leur stress de coûts avant activation virtuelle."});
});
