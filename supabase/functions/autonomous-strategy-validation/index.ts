import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { sendTelegramNotification } from "../_shared/telegram.ts";
import { evaluatePaperPromotion } from "../../../src/lib/engine/paper-execution.ts";

type Candidate={id:number;symbol:string;market_name:string;timeframe:string;strategy?:string;strategy_key?:string;direction:string;entry:number|string;stop_loss:number|string;take_profit:number|string;candle_at:string;created_at:string;market_regime?:string|null;regime_confidence?:number|null;regime_metrics?:Record<string,unknown>};
type Candle={candle_at:string;open:number|string;high:number|string;low:number|string;close:number|string};
type Strategy={id:string;engine_id:string;strategy_key:string;family:string;status:string;version:number;paper_started_at:string|null;activated_at:string|null;parameters?:Record<string,unknown>;approval_evidence?:Record<string,unknown>;discovery_metrics?:Record<string,unknown>;validation_metrics?:Record<string,unknown>;holdout_metrics?:Record<string,unknown>;stress_metrics?:Record<string,unknown>};
type Observation={engine_id:string;strategy_id:string;source_table:string;source_candidate_id:number;symbol:string;timeframe:string;direction:string;entry:number;stop_loss:number;take_profit:number;candidate_at:string;outcome:string;result_r:number|null;bars_to_resolution:number|null;resolved_at:string|null;data_quality:string;market_regime:string|null;regime_confidence:number|null;regime_metrics:Record<string,unknown>};
const SOURCES=[{engine:"DERIV",table:"deriv_strategy_candidates",key:"strategy"},{engine:"QUANT_1",table:"quant1_research_candidates",key:"strategy_key"}] as const;
const norm=(s:string)=>s.toLowerCase().replace(/[^a-z0-9_]+/g,"_").slice(0,100);
const num=(v:unknown)=>Number(v);
function metrics(rows:Observation[],costR=0){
 const rs=rows.filter(x=>x.outcome==="TP"||x.outcome==="SL").map(x=>(x.result_r??0)-costR);
 if(!rs.length)return {trades:0,expectancyR:0,profitFactor:0,maxDrawdownR:0,netR:0};
 const gains=rs.filter(x=>x>0).reduce((a,b)=>a+b,0),losses=-rs.filter(x=>x<0).reduce((a,b)=>a+b,0);
 let equity=0,peak=0,dd=0;for(const r of rs){equity+=r;peak=Math.max(peak,equity);dd=Math.max(dd,peak-equity);}
 return {trades:rs.length,expectancyR:equity/rs.length,profitFactor:losses===0?(gains>0?99:0):gains/losses,maxDrawdownR:dd,netR:equity};
}
function firstFutureIndex(bars:Candle[],candleAt:string):number{
 let lo=0,hi=bars.length,target=Date.parse(candleAt);
 while(lo<hi){const mid=(lo+hi)>>>1;if(Date.parse(bars[mid].candle_at)<=target)lo=mid+1;else hi=mid;}
 return lo;
}
function resolve(c:Candidate,bars:Candle[]):Observation{
 const entry=num(c.entry),sl=num(c.stop_loss),tp=num(c.take_profit),dir=c.direction.toLowerCase();
 const base:Observation={engine_id:"",strategy_id:"",source_table:"",source_candidate_id:c.id,symbol:c.symbol,timeframe:c.timeframe,direction:c.direction,entry,stop_loss:sl,take_profit:tp,candidate_at:c.candle_at,outcome:"PENDING",result_r:null,bars_to_resolution:null,resolved_at:null,data_quality:"PASS",market_regime:c.market_regime||null,regime_confidence:c.regime_confidence??null,regime_metrics:c.regime_metrics||{}};
 const risk=Math.abs(entry-sl);const valid=Number.isFinite(entry)&&Number.isFinite(sl)&&Number.isFinite(tp)&&entry>0&&sl>0&&tp>0&&risk>0&&((dir==="long"||dir==="buy")?sl<entry&&tp>entry:sl>entry&&tp<entry);
 if(!valid){base.outcome="INVALID";base.data_quality="INVALID";return base;}
 const frameSeconds:Record<string,number>={M1:60,M15:900,H1:3600,H4:14400,D1:86400};
 const interval=frameSeconds[c.timeframe];
 const start=firstFutureIndex(bars,c.candle_at),future=bars.slice(start,start+100);
 if(!interval||!future.length)return base;
 if(Math.abs(Date.parse(future[0].candle_at)-(Date.parse(c.candle_at)+interval*1000))>1500){base.data_quality="GAP";return base;}
 for(let i=0;i<future.length;i++){
  const b=future[i],hi=num(b.high),lo=num(b.low);
  if(i>0&&Math.abs(Date.parse(b.candle_at)-Date.parse(future[i-1].candle_at)-interval*1000)>1500){base.data_quality="GAP";return base;}
  if(![hi,lo].every(Number.isFinite)||hi<lo){base.outcome="INVALID";base.data_quality="INVALID";return base;}
  const long=dir==="long"||dir==="buy";
  const hitTp=long?hi>=tp:lo<=tp,hitSl=long?lo<=sl:hi>=sl;
  if(hitTp&&hitSl){base.outcome="AMBIGUOUS";base.bars_to_resolution=i+1;base.resolved_at=b.candle_at;return base;}
  if(hitTp){base.outcome="TP";base.result_r=Math.abs(tp-entry)/risk;base.bars_to_resolution=i+1;base.resolved_at=b.candle_at;return base;}
  if(hitSl){base.outcome="SL";base.result_r=-1;base.bars_to_resolution=i+1;base.resolved_at=b.candle_at;return base;}
 }
 if(future.length===100){base.outcome="TIMEOUT";base.bars_to_resolution=100;base.resolved_at=future[99].candle_at;}
 return base;
}
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return Response.json({error:"POST requis"},{status:405});
 const base=Deno.env.get("SUPABASE_URL")||"",key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!base||!key)return Response.json({error:"Configuration absente"},{status:500});
 const headers={apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"};
 const auth=await fetch(base+"/rest/v1/rpc/verify_deriv_worker_secret",{method:"POST",headers,body:JSON.stringify({candidate:req.headers.get("x-worker-secret")||""})});
 if(!auth.ok||await auth.json()!==true)return Response.json({error:"Non autorise"},{status:401});
 const rest=async(path:string,init:RequestInit={})=>{const response=await fetch(base+"/rest/v1/"+path,{...init,headers:{...headers,...(init.headers||{})}});const body=await response.text();if(!response.ok)throw new Error("DB "+response.status+" "+body.slice(0,240));return body?JSON.parse(body):null;};
 const fetchAll=async(path:string,pageSize=500,maxRows=20000)=>{const all:any[]=[];for(let offset=0;offset<maxRows;offset+=pageSize){const separator=path.includes("?")?"&":"?";const page=await rest(path+separator+"offset="+offset+"&limit="+pageSize) as any[];all.push(...page);if(page.length<pageSize)break;}return all;};
 const summary:any[]=[];const errors:string[]=[];
 for(const source of SOURCES){
  try{
   const strategySelect="select=id,engine_id,strategy_key,family,status,version,paper_started_at,activated_at,parameters,approval_evidence,discovery_metrics,validation_metrics,holdout_metrics,stress_metrics";
   const activeStrategies=await rest("autonomous_strategies?engine_id=eq."+source.engine+"&status=eq.active&"+strategySelect+"&order=updated_at.asc,id.asc&limit=10") as Strategy[];
   const reviewStrategies=await rest("autonomous_strategies?engine_id=eq."+source.engine+"&status=in.(discovered,paper)&"+strategySelect+"&order=updated_at.asc,id.asc&limit=3") as Strategy[];
   const strategyById=new Map<string,Strategy>();
   for(const strategy of [...activeStrategies,...reviewStrategies])strategyById.set(strategy.id,strategy);
   const strategies=[...strategyById.values()];
   const strategyMap=new Map(strategies.map(s=>[s.strategy_key,s]));
   if(!strategies.length){summary.push({engine:source.engine,candidates:0,strategies:[]});continue;}
   const candidates=await fetchAll(source.table+"?select=id,symbol,market_name,timeframe,"+source.key+",direction,entry,stop_loss,take_profit,candle_at,created_at,market_regime,regime_confidence,regime_metrics&order=created_at.desc,id.desc",500,5000) as Candidate[];
   const uniqueMap=new Map<string,Candidate>();
   for(const c of candidates){const family=norm(String((c as any)[source.key]||""));const key=family+"|"+c.symbol+"|"+c.timeframe+"|"+c.candle_at;if(!uniqueMap.has(key))uniqueMap.set(key,c);}
   const uniqueCandidates=[...uniqueMap.values()];
   const grouped=new Map<string,Candidate[]>();
   for(const c of uniqueCandidates){const keyName=norm(String((c as any)[source.key]||""));if(!strategyMap.has(keyName))continue;const k=c.symbol+"|"+c.timeframe;const list=grouped.get(k)||[];list.push(c);grouped.set(k,list);}
   const candleMap=new Map<string,Candle[]>();let candleFailures=0;
   for(const [k,list] of grouped){
    const [symbol,timeframe]=k.split("|");
    try{
     const frameSeconds:Record<string,number>={M1:60,M15:900,H1:3600,H4:14400,D1:86400};
     const interval=frameSeconds[timeframe]||0;
     if(!interval)throw new Error("Timeframe inconnu");
     const from=Math.min(...list.map(c=>Date.parse(c.candle_at)));
     const to=Math.max(...list.map(c=>Date.parse(c.candle_at)))+interval*1000*100;
     const query="deriv_market_candles?select=candle_at,open,high,low,close&symbol=eq."+encodeURIComponent(symbol)+"&timeframe=eq."+encodeURIComponent(timeframe)+"&candle_at=gte."+encodeURIComponent(new Date(from).toISOString())+"&candle_at=lte."+encodeURIComponent(new Date(to).toISOString())+"&order=candle_at.asc";
     const rows=await fetchAll(query,500,5000) as Candle[];
     candleMap.set(k,rows);
    }catch{candleFailures++;}
   }
   const observations:Observation[]=[];
   for(const c of uniqueCandidates){
    const sk=norm(String((c as any)[source.key]||"")),strategy=strategyMap.get(sk);if(!strategy)continue;
    const k=c.symbol+"|"+c.timeframe,bars=candleMap.get(k);if(!bars)continue;
    const o=resolve(c,bars);o.engine_id=source.engine;o.strategy_id=strategy.id;o.source_table=source.table;
    observations.push(o);
   }
   for(let i=0;i<observations.length;i+=250){
    await rest("autonomous_strategy_observations?on_conflict=engine_id,strategy_id,symbol,timeframe,candidate_at",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(observations.slice(i,i+250))});
   }
   const strategyResults=[];
    for(const strategy of strategies){
     const id=strategy.id;
     const items0=await fetchAll("autonomous_strategy_observations?engine_id=eq."+source.engine+"&strategy_id=eq."+id+"&select=symbol,timeframe,direction,entry,stop_loss,take_profit,candidate_at,outcome,result_r,bars_to_resolution,resolved_at,data_quality,market_regime,regime_confidence,regime_metrics&outcome=in.(TP,SL)&order=candidate_at.asc,id.asc",500,5000) as Observation[];
     const items=items0.filter(x=>x.outcome==="TP"||x.outcome==="SL").sort((a,b)=>Date.parse(a.candidate_at)-Date.parse(b.candidate_at));
    const n=items.length,discovery=items.slice(0,Math.floor(n*.6)),validation=items.slice(Math.floor(n*.6),Math.floor(n*.8)),holdout=items.slice(Math.floor(n*.8));
    const folds=[items.slice(0,Math.floor(n/3)),items.slice(Math.floor(n/3),Math.floor(2*n/3)),items.slice(Math.floor(2*n/3))].map(x=>metrics(x));
    const normal={discovery:metrics(discovery),validation:metrics(validation),holdout:metrics(holdout)};
    const stress={cost_0_10R:metrics(holdout,.1),cost_0_20R:metrics(holdout,.2)};
    const symbols=[...new Set(items.map(x=>x.symbol))],frames=[...new Set(items.map(x=>x.timeframe))];
    const latest=items.reduce((v,x)=>Math.max(v,Date.parse(x.resolved_at||x.candidate_at)),0);
    const blockers:string[]=[];
    const strategy=strategies.find(s=>s.id===id)!;
    const variantLab=strategy.parameters?.variant_lab===true&&strategy.approval_evidence?.source==="autonomous_variant_lab";
    const variantDiscovery=strategy.discovery_metrics||{},variantValidation=strategy.validation_metrics||{},variantHoldout=strategy.holdout_metrics||{},variantStress=strategy.stress_metrics||{};
    const variantWalkForward=Array.isArray(strategy.approval_evidence?.walk_forward)?strategy.approval_evidence!.walk_forward as any[]:[];
    const variantWalkForwardPasses=variantWalkForward.filter(f=>Number(f.trades)>=5&&Number(f.expectancyR)>0.02&&(f.profitFactor===null||Number(f.profitFactor)>=1.1)&&Number(f.maxDrawdownR)<Math.max(8,Number(f.netR)*1.5)).length;
    const variantStressProfitFactor=variantStress.profitFactor===null?99:num(variantStress.profitFactor);
    const variantLabPass=variantLab&&strategy.approval_evidence?.holdout_approved===true&&
      num(variantDiscovery.trades)>=8&&num(variantValidation.trades)>=8&&num(variantHoldout.trades)>=8&&
      variantWalkForward.length===3&&variantWalkForwardPasses>=2&&
      num(variantStress.expectancyR)>0&&variantStressProfitFactor>=1.05&&num(variantStress.maxDrawdownR)<=8&&num(variantStress.netR)>0;
    if(normal.discovery.trades<30)blockers.push("30 trades de découverte minimum");
    if(normal.validation.trades<20)blockers.push("20 trades de validation minimum");
    if(normal.holdout.trades<30)blockers.push("30 trades holdout minimum");
    if(folds.length<3||folds.filter(f=>f.trades>=15&&f.expectancyR>0&&f.profitFactor>=1.05&&f.maxDrawdownR<=8).length<2)blockers.push("validation walk-forward insuffisante");
    blockers.push("30 trades paper trading réels et 14 jours d'observation non encore établis");
    const evidence={method:variantLabPass?"deterministic 30-variant discovery with chronological validation, holdout and stressed holdout; forward paper still mandatory":"chronological forward OHLC replay; signal candle excluded; first TP/SL touch wins; same-bar TP+SL is ambiguous and excluded",sample_total:variantLabPass?num(variantDiscovery.trades)+num(variantValidation.trades)+num(variantHoldout.trades):n,discovery:variantLabPass?variantDiscovery:normal.discovery,validation:variantLabPass?variantValidation:normal.validation,holdout:variantLabPass?variantHoldout:normal.holdout,walk_forward:variantLabPass?(strategy.approval_evidence?.walk_forward||[]):folds,stress:variantLabPass?{cost_0_20R:variantStress,source:"autonomous_variant_lab"}:stress,stress_cost_assumptions_r:variantLabPass?[.04,.2]:[.1,.2],variant_lab:variantLab?strategy.approval_evidence:null,paper:{trades:0,observed_days:0,expectancyR:0,profitFactor:0,maxDrawdownR:0,netR:0,dataQualityPass:false,executionModelPass:false},tested_symbols:variantLab?[String(strategy.parameters?.symbol||"")]:symbols,tested_timeframes:variantLab?[String(strategy.parameters?.timeframe||"")]:frames,data_as_of:latest?new Date(latest).toISOString():null,promotion_blockers:blockers,backtest_only:true,live_orders:false};
    const foldsPassing=folds.filter(f=>f.trades>=15&&f.expectancyR>0&&f.profitFactor>=1.05&&f.maxDrawdownR<=8).length;
    const backtestPass=variantLabPass||(normal.discovery.trades>=30&&normal.validation.trades>=20&&normal.holdout.trades>=30&&
      [normal.discovery,normal.validation,normal.holdout].every(m=>m.expectancyR>.05&&m.profitFactor>=1.2&&m.maxDrawdownR<=8&&m.netR>0)&&
      stress.cost_0_10R.expectancyR>0&&stress.cost_0_10R.profitFactor>=1.05&&stress.cost_0_10R.netR>0&&folds.length===3&&foldsPassing>=2);
    let strategyStatus=strategy.status,paperStartedAt=strategy.paper_started_at,activationAt=strategy.activated_at||null;
    if(strategy.status==="discovered"&&backtestPass){
      paperStartedAt=new Date().toISOString();strategyStatus="paper";
      const patch=variantLabPass
       ?{status:"paper",paper_started_at:paperStartedAt,approval_evidence:{...evidence,promotion_blockers:["Paper trading prospectif requis : 30 trades et 14 jours","Stress de coûts virtuels prospectif à 0,20R et validation par régime requis"]},updated_at:paperStartedAt}
       :{status:"paper",paper_started_at:paperStartedAt,discovery_metrics:normal.discovery,validation_metrics:normal.validation,holdout_metrics:normal.holdout,stress_metrics:stress,approval_evidence:{...evidence,promotion_blockers:["Paper trading prospectif requis : 30 trades et 14 jours","Stress de coûts virtuels prospectif à 0,20R requis"]},updated_at:paperStartedAt};
      await rest("autonomous_strategies?id=eq."+id,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify(patch)});
      await rest("autonomous_research_events",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify([{engine_id:source.engine,strategy_id:id,event_type:"strategy_entered_paper",payload:{backtestPass:true,variant_lab:variantLabPass,started_at:paperStartedAt,evidence}}])});
    }else if(!variantLab){
      await rest("autonomous_strategies?id=eq."+id,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({discovery_metrics:normal.discovery,validation_metrics:normal.validation,holdout_metrics:normal.holdout,stress_metrics:stress,approval_evidence:evidence,updated_at:new Date().toISOString()})});
    }else{
      await rest("autonomous_strategies?id=eq."+id,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({updated_at:new Date().toISOString()})});
    }
    if((strategyStatus==="paper"||strategyStatus==="active")&&paperStartedAt){
      const paperCandidates=uniqueCandidates.filter(c=>norm(String((c as any)[source.key]||""))===strategy.strategy_key&&Date.parse(c.created_at)>Date.parse(paperStartedAt!)).slice(0,200);
      const newPaper:Observation[]=paperCandidates.map(c=>{const o=resolve(c,candleMap.get(c.symbol+"|"+c.timeframe)||[]);o.engine_id=source.engine;o.strategy_id=id;o.source_table=source.table;return o;});
      for(let pi=0;pi<newPaper.length;pi+=200){
        const batch=newPaper.slice(pi,pi+200).map(o=>({...o,outcome:o.outcome,result_r:o.result_r}));
        await rest("autonomous_strategy_paper_trades?on_conflict=engine_id,strategy_id,symbol,timeframe,candidate_at",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=minimal"},body:JSON.stringify(batch)});
      }
      const paperRows=await fetchAll("autonomous_strategy_paper_trades?strategy_id=eq."+id+"&select=id,engine_id,strategy_id,source_table,source_candidate_id,symbol,timeframe,direction,entry,stop_loss,take_profit,candidate_at,outcome,result_r,bars_to_resolution,resolved_at,data_quality,market_regime,regime_confidence,regime_metrics&order=candidate_at.asc,id.asc",500,2000) as any[];
      for(const pending of paperRows.filter(p=>p.outcome==="PENDING").slice(0,100)){
        const c:Candidate={id:pending.source_candidate_id,symbol:pending.symbol,market_name:pending.symbol,timeframe:pending.timeframe,direction:pending.direction,entry:pending.entry,stop_loss:pending.stop_loss,take_profit:pending.take_profit,candle_at:pending.candidate_at,created_at:pending.candidate_at,market_regime:pending.market_regime,regime_confidence:pending.regime_confidence,regime_metrics:pending.regime_metrics};
        const o=resolve(c,candleMap.get(pending.symbol+"|"+pending.timeframe)||[]);
        if(o.outcome!=="PENDING"||o.data_quality!=="PASS"){
          await rest("autonomous_strategy_paper_trades?id=eq."+pending.id,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({outcome:o.outcome,result_r:o.result_r,bars_to_resolution:o.bars_to_resolution,resolved_at:o.resolved_at,data_quality:o.data_quality})});
        }
      }
      const refreshed=await fetchAll("autonomous_strategy_paper_trades?strategy_id=eq."+id+"&select=symbol,outcome,result_r,candidate_at,resolved_at,data_quality,market_regime,regime_confidence,regime_metrics&order=candidate_at.asc",500,2000) as any[];
      const paperResolved=refreshed.filter(p=>p.outcome==="TP"||p.outcome==="SL").map(p=>({outcome:p.outcome,result_r:num(p.result_r),candidate_at:p.candidate_at,resolved_at:p.resolved_at,data_quality:p.data_quality,market_regime:p.market_regime||null,regime_confidence:p.regime_confidence??null,regime_metrics:p.regime_metrics||{},symbol:p.symbol})) as Observation[];
      const pm=metrics(paperResolved),observedDays=Math.max(0,(Date.now()-Date.parse(paperStartedAt))/86400000);
      const paperStress=metrics(paperResolved,.2),dataQualityPass=refreshed.every(p=>p.data_quality==="PASS");
      const promotion=evaluatePaperPromotion({paper:pm,stress:paperStress,observedDays,dataQualityPass});
      const paperSampleMature=promotion.mature,executionModelPass=promotion.executionModelPass,paperPerformancePass=promotion.performancePass;
      const regimePerformance=Object.fromEntries([...new Set(paperResolved.filter(p=>(p.outcome==="TP"||p.outcome==="SL")&&p.market_regime).map(p=>p.market_regime!))].map(regime=>{const sample=paperResolved.filter(p=>p.market_regime===regime&&(p.outcome==="TP"||p.outcome==="SL"));const stress=metrics(sample,.2);return [regime,{trades:stress.trades,expectancyR:stress.expectancyR,profitFactor:stress.profitFactor,maxDrawdownR:stress.maxDrawdownR,netR:stress.netR}];}));
      const marketPerformance=Object.fromEntries([...new Set(paperResolved.filter(p=>(p.outcome==="TP"||p.outcome==="SL")&&p.symbol).map(p=>p.symbol))].map(symbol=>{const sample=paperResolved.filter(p=>p.symbol===symbol&&(p.outcome==="TP"||p.outcome==="SL"));const stress=metrics(sample,.2);return [symbol,{trades:stress.trades,expectancyR:stress.expectancyR,profitFactor:stress.profitFactor,maxDrawdownR:stress.maxDrawdownR,netR:stress.netR}];}));
      const paperEvidence={...pm,observedDays,distinctSessions:new Set(paperResolved.map(p=>String(p.candidate_at).slice(0,10))).size,dataQualityPass,executionModelPass,regimePerformance,marketPerformance,executionModel:{method:"conservative virtual adverse-cost stress applied independently to each resolved paper trade",costR:.2,metrics:paperStress,empiricalBrokerFillData:false}};
      const paperBlockers:string[]=promotion.blockers;
      const paperPerformanceFailed=promotion.suspend;
      if((strategyStatus==="paper"||strategyStatus==="active")&&paperPerformanceFailed){
        strategyStatus="suspended";
        const suspendedAt=new Date().toISOString();
        await rest("autonomous_strategies?id=eq."+id,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status:"suspended",suspended_at:suspendedAt,paper_metrics:paperEvidence,approval_evidence:{...evidence,paper:paperEvidence,promotion_blockers:[...paperBlockers,"Stratégie suspendue automatiquement après dégradation statistiquement évaluable"]},updated_at:suspendedAt})});
        await rest("autonomous_research_events",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify([{engine_id:source.engine,strategy_id:id,event_type:"strategy_auto_suspended",payload:{reason:"paper_performance_degraded",paper:paperEvidence,thresholds:{minimumTrades:30,minimumDays:14,minimumExpectancyR:.03,minimumProfitFactor:1.15,maximumDrawdownR:8}}}])});
        await sendTelegramNotification({engineId:source.engine,eventType:"strategy_suspended",eventKey:id+":"+suspendedAt,message:"STRATÉGIE SUSPENDUE · "+source.engine+"\nStratégie : "+strategy.strategy_key+" v"+strategy.version+"\nMotif : dégradation mesurée en paper trading\nTrades : "+pm.trades+" · Expectancy : "+Number(pm.expectancyR).toFixed(3)+"R · PF : "+Number(pm.profitFactor).toFixed(2)+"\nLa stratégie reste suspendue jusqu’à une nouvelle validation."});
      }else if(strategyStatus==="paper"&&paperSampleMature&&paperPerformancePass&&executionModelPass){
        activationAt=new Date().toISOString();strategyStatus="active";
        await rest("autonomous_strategies?id=eq."+id,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status:"active",activated_at:activationAt,paper_metrics:paperEvidence,approval_evidence:{...evidence,paper:paperEvidence,execution_model:paperEvidence.executionModel,promotion_blockers:[]},updated_at:activationAt})});
        await rest("autonomous_research_events",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify([{engine_id:source.engine,strategy_id:id,event_type:"strategy_auto_activated",payload:{activated_at:activationAt,paper:paperEvidence,execution_model:paperEvidence.executionModel}}])});
      }else{
        await rest("autonomous_strategies?id=eq."+id,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({paper_metrics:paperEvidence,approval_evidence:{...evidence,paper:paperEvidence,execution_model:paperEvidence.executionModel,promotion_blockers:paperBlockers},updated_at:new Date().toISOString()})});
      }
      blockers.splice(0,blockers.length,...paperBlockers);
    }
    if(strategyStatus==="active"&&activationAt){
      await sendTelegramNotification({engineId:source.engine,eventType:"strategy_activated",eventKey:id+":"+activationAt,message:"STRATÉGIE ACTIVÉE · "+source.engine+"\nStratégie : "+strategy.strategy_key+" v"+strategy.version+"\nActivation : "+activationAt+"\nLe moteur reste en simulation virtuelle uniquement."});
      const frameSeconds:Record<string,number>={M1:60,M15:900,H1:3600,H4:14400,D1:86400};
      const liveByMarket=new Map<string,Candidate>();for(const candidate of candidates){if(norm(String((candidate as any)[source.key]||""))!==strategy.strategy_key||Date.parse(candidate.created_at)<=Date.parse(activationAt!))continue;const marketKey=candidate.symbol+"|"+candidate.timeframe;if(!liveByMarket.has(marketKey))liveByMarket.set(marketKey,candidate);}const liveCandidates=[...liveByMarket.values()].slice(0,20);
      let confirmed=0;
      for(const c of liveCandidates){
        const seconds=frameSeconds[c.timeframe]||0,expires=Date.parse(c.candle_at)+seconds*3000;
        if(!seconds||expires<=Date.now())continue;
        const side=["long","buy"].includes(c.direction.toLowerCase())?"BUY":"SELL";
        const confirmedSignal=await rest("rpc/confirm_engine_signal",{method:"POST",body:JSON.stringify({p_engine_id:source.engine,p_signal_key:source.table+":"+strategy.id+":"+c.symbol+":"+c.timeframe+":"+c.candle_at,p_symbol:c.symbol,p_side:side,p_entry:num(c.entry),p_stop_loss:num(c.stop_loss),p_take_profit:num(c.take_profit),p_strategy_key:strategy.strategy_key,p_strategy_version:strategy.version,p_expires_at:new Date(expires).toISOString(),p_market_regime:c.market_regime||null,p_regime_confidence:c.regime_confidence??null,p_regime_metrics:c.regime_metrics||{}})});
        if(confirmedSignal)await sendTelegramNotification({engineId:source.engine,eventType:"signal_confirmed",eventKey:String(c.id),message:"SIGNAL CONFIRMÉ · "+source.engine+"\nMarché : "+c.symbol+" · "+c.timeframe+"\nDirection : "+side+"\nEntrée : "+num(c.entry)+"\nStop Loss : "+num(c.stop_loss)+"\nTake Profit : "+num(c.take_profit)+"\nStratégie : "+strategy.strategy_key+" v"+strategy.version+"\nExpiration : "+new Date(expires).toISOString()});
        confirmed++;
      }
      strategyResults.push({strategy_id:id,trades:n,status:strategyStatus,confirmed_signals:confirmed,blockers});
    }else{
      strategyResults.push({strategy_id:id,trades:n,status:strategyStatus,paper_trades:strategyStatus==="paper",blockers});
    }
   }
   summary.push({engine:source.engine,candidates:candidates.length,unique_candidate_candles:uniqueCandidates.length,market_timeframe_groups:grouped.size,candle_failures:candleFailures,observations:observations.length,resolved:observations.filter(x=>x.outcome==="TP"||x.outcome==="SL").length,ambiguous:observations.filter(x=>x.outcome==="AMBIGUOUS").length,pending:observations.filter(x=>x.outcome==="PENDING").length,strategies:strategyResults});
  }catch(e){errors.push(source.engine+": "+String(e).slice(0,300));}
 }
 return Response.json({status:errors.length?"partial":"completed",results:summary,errors,promotion_enabled:true,live_orders:false,note:"Activation automatique uniquement après 30 trades et 14 jours de paper trading, qualité de données validée, performance minimale et stress de coûts virtuels adverse de 0,20R positif. Aucun ordre réel."});
});
