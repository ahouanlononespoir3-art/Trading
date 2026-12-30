import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { discoverStrategies } from "../../../src/lib/engine/strategy-discovery.ts";
import { normalizeCandleSeries } from "../../../src/lib/engine/candle-series.ts";
type Engine="DERIV"|"QUANT_1";
type SeriesRow={symbol:string;timeframe:string;candle_at:string;open:number|string;high:number|string;low:number|string;close:number|string};
type Strategy={id:string;strategy_key:string;family:string;version:number;status:string;parameters:Record<string,unknown>};
const ENGINES:Engine[]=["DERIV","QUANT_1"];
const timeframeSeconds:Record<string,number>={M15:900,H1:3600};
const clean=(value:string)=>value.toLowerCase().replace(/[^a-z0-9_]+/g,"_").replace(/^_+|_+$/g,"").slice(0,90);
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
 for(const row of seriesRows){const k=row.symbol+"|"+row.timeframe;const list=grouped.get(k)||[];list.push(row);grouped.set(k,list);}
 const runId=crypto.randomUUID(),now=Date.now(),results:any[]=[];
 await rest("autonomous_strategy_variant_runs?created_at=lt."+encodeURIComponent(new Date(now-180*24*60*60*1000).toISOString()),{method:"DELETE",headers:{Prefer:"return=minimal"}});
 for(const engine of ENGINES){
  let createdStrategies=0,variantRecords=0,staleSeries=0,errors=0;
  const lastRuns=await rest("autonomous_strategy_variant_runs?engine_id=eq."+engine+"&select=symbol,timeframe,created_at&order=created_at.desc&limit=5000") as {symbol:string;timeframe:string;created_at:string}[];
  const lastVariantRun=new Map<string,number>();
  for(const item of lastRuns){const k=item.symbol+"|"+item.timeframe;if(!lastVariantRun.has(k))lastVariantRun.set(k,Date.parse(item.created_at));}
  let strategies=await rest("autonomous_strategies?engine_id=eq."+engine+"&select=id,strategy_key,family,version,status,parameters&limit=2000") as Strategy[];
  for(const [seriesKey,rows] of grouped){
   try{
    const first=rows[0],seconds=timeframeSeconds[first.timeframe];if(!seconds)continue;
    const raw=rows.map(row=>({epoch:Math.floor(Date.parse(row.candle_at)/1000),open:Number(row.open),high:Number(row.high),low:Number(row.low),close:Number(row.close)})).sort((a,b)=>a.epoch-b.epoch);
    const normalized=normalizeCandleSeries(raw,seconds,Math.floor(now/1000),400,2);
    if(!normalized.valid||normalized.analysisCandles.length<400){staleSeries++;continue;}
    const candles=normalized.analysisCandles;
    if(now-(lastVariantRun.get(seriesKey)||0)<=24*60*60*1000)continue;
    const discovery=discoverStrategies({symbol:first.symbol,timeframeSeconds:seconds,candles,costR:.04,minimumTrades:8});
    const leaderboard=discovery.leaderboard||[];
    if(leaderboard.length){
     const records=leaderboard.map(variant=>({engine_id:engine,run_id:runId,symbol:first.symbol,timeframe:first.timeframe,
      variant_id:variant.id,family:variant.family,parameters:variant.parameters,discovery_metrics:variant.discovery,
      validation_metrics:{...variant.validation,walkForward:variant.walkForward},holdout_metrics:variant.holdout,
      stressed_holdout_metrics:variant.stressedHoldout,approved:variant.approved,selected:discovery.selected?.id===variant.id,
      rejection_reasons:variant.rejectionReasons}));
     await rest("autonomous_strategy_variant_runs",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify(records)});
     variantRecords+=records.length;
    }else{
     await rest("autonomous_strategy_variant_runs",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify([{engine_id:engine,run_id:runId,symbol:first.symbol,timeframe:first.timeframe,
      variant_id:"NO_APPROVED_VARIANT",family:"NONE",parameters:{},discovery_metrics:{candidatesEvaluated:discovery.candidatesEvaluated},
      validation_metrics:{},holdout_metrics:{},stressed_holdout_metrics:{},approved:false,selected:false,
      rejection_reasons:["Aucune variante n'a franchi découverte, validation, walk-forward et holdout stressé."]}])});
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
       engine_id:engine,strategy_key:strategyKey,family:selected.family,version:nextVersion,parameters,status:"discovered",
       discovery_metrics:selected.discovery,validation_metrics:{...selected.validation,walkForward:selected.walkForward},
       holdout_metrics:selected.holdout,stress_metrics:selected.stressedHoldout,rejection_reasons:[],
       approval_evidence:{source:"autonomous_variant_lab",symbol:first.symbol,timeframe:first.timeframe,
        selected_variant:selected.id,split:discovery.split,costR:discovery.costR,stressedCostR:discovery.stressedCostR,
        limitations:discovery.limitations,walk_forward:selected.walkForward,holdout_approved:true,
        promotion_blockers:["Paper trading prospectif : 30 trades et 14 jours minimum","Stress de coûts virtuels à 0,20R et validation par régime requis"]}
      }])});
      if(inserted?.[0]){strategies.push(inserted[0] as Strategy);createdStrategies++;}
     }
    }
    lastVariantRun.set(seriesKey,now);
   }catch(error){errors++;results.push({engine,series:seriesKey,error:String(error).slice(0,180)});}
  }
  results.push({engine,series:grouped.size,variant_records:variantRecords,strategies_created:createdStrategies,stale_series:staleSeries,errors});
 }
 return Response.json({status:results.some(x=>x.errors>0)?"partial":"completed",run_id:runId,results,
  note:"Le laboratoire génère et valide les variantes indépendamment pour chaque moteur. Les variantes retenues sont ensuite alimentées par les scanners avec des ticks frais, puis doivent réussir le paper trading prospectif et le stress de coûts avant activation virtuelle.",
  live_orders:false});
});
