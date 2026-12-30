import { normalizeCandleSeries } from "../../../src/lib/engine/candle-series.ts";
import { getMarketScanHealth } from "../../../src/lib/engine/market-scan.ts";
import { classifyMarketRegime } from "../../../src/lib/engine/market-regime.ts";
import { evaluateLatestDiscoverySignal, type DiscoveryFamily } from "../../../src/lib/engine/strategy-discovery.ts";

Deno.serve(async (req: Request) => {
 if (req.method !== "POST") return Response.json({error:"POST requis"},{status:405});
 const supplied=req.headers.get("x-worker-secret")||"";
 const authBase=Deno.env.get("SUPABASE_URL")||"", authKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 const auth=await fetch(authBase+"/rest/v1/rpc/verify_deriv_worker_secret",{method:"POST",headers:{apikey:authKey,Authorization:"Bearer "+authKey,"Content-Type":"application/json"},body:JSON.stringify({candidate:supplied})});
 if(!auth.ok || await auth.json()!==true) return Response.json({error:"Non autorise"},{status:401});
 const base=Deno.env.get("SUPABASE_URL")||"", key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!base||!key)return Response.json({error:"Configuration absente"},{status:500});
 const headers={apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"};
 const rest=async(path:string,init:RequestInit={})=>{const r=await fetch(base+"/rest/v1/"+path,{...init,headers:{...headers,...(init.headers||{})}});const t=await r.text();if(!r.ok)throw new Error("DB "+r.status+" "+t.slice(0,250));return t?JSON.parse(t):null;};
 const leaseToken=await rest("rpc/claim_deriv_scan",{method:"POST",body:"{}"});
 if(typeof leaseToken!=="string"||!leaseToken)return Response.json({status:"skipped",reason:"Un autre scan détient le verrou"},{status:202});
 const run=(await rest("deriv_scan_runs",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify([{status:"running",markets_total:0}])}))[0];
 const marketLimit=20;
 // Keep older-than-60-day requests below Deriv's separate 30/minute history bucket: only D1 is >60 days (20 requests per scan).
  const frames=[["M1",60,5000],["M15",900,3000],["H1",3600,1000],["H4",14400,300],["D1",86400,1000]] as const;
 const norm=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]/g,"").replace(/index$/,"");
 const ws=new WebSocket("wss://api.derivws.com/trading/v1/options/ws/public");
 const pending=new Map<number,any>();let rid=0;
 const ask=(payload:any)=>new Promise<any>((resolve,reject)=>{const id=++rid;const timer=setTimeout(()=>{pending.delete(id);reject(new Error("Deriv timeout"));},16000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({...payload,req_id:id}));});
 try {
  await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error("Deriv connexion timeout")),12000);ws.onopen=()=>{clearTimeout(timer);resolve();};ws.onerror=()=>{clearTimeout(timer);reject(new Error("Deriv WebSocket error"));};ws.onmessage=e=>{let d:any;try{d=JSON.parse(String(e.data));}catch{return;}const id=Number(d.req_id||d.echo_req?.req_id||0),p=pending.get(id);if(p){pending.delete(id);clearTimeout(p.timer);d.error?p.reject(new Error(d.error.message||"Deriv error")):p.resolve(d);}};ws.onclose=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(new Error("Socket ferme"));}pending.clear();};});
  const cat=await ask({active_symbols:"brief"}),list=Array.isArray(cat.active_symbols)?cat.active_symbols:[];
  const isSynthetic=(s:any)=>{const label=String(s.display_name||s.underlying_symbol_name||"").toLowerCase();const category=String(s.market_display_name||s.market||"").toLowerCase();return /volatility|boom|crash|step index|range break|jump index|drift switch|daily reset/.test(label)||/synthetic/.test(category);};
  const allMarkets=list.filter((s:any)=>!s.is_trading_suspended&&isSynthetic(s)).map((s:any)=>({name:String(s.display_name||s.underlying_symbol_name||s.symbol||""),symbol:String(s.underlying_symbol||s.symbol||"")})).filter((m:any)=>m.symbol);
  const uniqueMarkets=Array.from(new Map<string,{name:string;symbol:string}>(allMarkets.map((m:any)=>[m.symbol,m] as [string,{name:string;symbol:string}])).values());
  const engineState=(await rest("autonomous_engine_state?engine_id=eq.DERIV&select=settings"))[0]||{settings:{}};
  const variantStrategies=await rest("autonomous_strategies?engine_id=eq.DERIV&status=in.(discovered,paper,active)&select=strategy_key,family,version,status,parameters&limit=2000") as any[];
  const cursorRaw=Number(engineState.settings?.deriv_market_cursor||0);
  const marketOffset=uniqueMarkets.length?((Number.isSafeInteger(cursorRaw)?cursorRaw:0)%uniqueMarkets.length):0;
  const resolved=uniqueMarkets.length<=marketLimit?uniqueMarkets:[...uniqueMarkets.slice(marketOffset),...uniqueMarkets.slice(0,marketOffset)].slice(0,marketLimit);
  const nextCursor=uniqueMarkets.length?(marketOffset+resolved.length)%uniqueMarkets.length:0;
  await rest("deriv_scan_runs?id=eq."+run.id,{method:"PATCH",body:JSON.stringify({markets_total:uniqueMarkets.length,metadata:{market_catalogue_total:uniqueMarkets.length,market_offset:marketOffset,market_limit:marketLimit,next_market_cursor:nextCursor,dynamic_catalogue:true}})});
  const ticks=new Map<string,any>();let tickOk=0,tickBad=0;const tickMissing=new Set<string>();
  const candles:any[]=[],signals:any[]=[];const regimeDistribution:Record<string,number>={};let good=0,bad=0,candleGapFrames=0,candleGapIntervals=0;const historyFailed=new Set<string>(),historyShort=new Set<string>(),historyInvalid=new Set<string>(),historyContiguousShort=new Set<string>(),historyBoundaryRows=new Set<string>(),tickStaleFrames=new Set<string>();const historyInvalidSamples:any[]=[];const histories=new Map<string,any[]>();
  const ema=(v:number[],p:number)=>{const o=Array(v.length).fill(NaN);if(v.length<p)return o;let x=v.slice(0,p).reduce((a,b)=>a+b,0)/p;o[p-1]=x;for(let i=p;i<v.length;i++)x=o[i]=v[i]*2/(p+1)+x*(1-2/(p+1));return o;};
  const rsi=(v:number[])=>{const o=Array(v.length).fill(NaN);if(v.length<15)return o;let g=0,l=0;for(let i=1;i<=14;i++){const d=v[i]-v[i-1];g+=Math.max(0,d);l+=Math.max(0,-d);}let ag=g/14,al=l/14;o[14]=al===0?(ag===0?50:100):100-100/(1+ag/al);for(let i=15;i<v.length;i++){const d=v[i]-v[i-1];ag=(ag*13+Math.max(0,d))/14;al=(al*13+Math.max(0,-d))/14;o[i]=al===0?(ag===0?50:100):100-100/(1+ag/al);}return o;};
  const atr=(c:any[])=>{const tr=c.map((x:any,i:number)=>i?Math.max(x.high-x.low,Math.abs(x.high-c[i-1].close),Math.abs(x.low-c[i-1].close)):x.high-x.low);const o=Array(c.length).fill(NaN);if(c.length<14)return o;let a=tr.slice(0,14).reduce((x:number,y:number)=>x+y,0)/14;o[13]=a;for(let i=14;i<c.length;i++)o[i]=a=(a*13+tr[i])/14;return o;};
  for(const m of resolved){
   // Fetch all five histories for this market, then obtain a fresh quote immediately before evaluation.
   for(const [tf,seconds,historyCount] of frames){
    try{
     const d=await ask({ticks_history:m.symbol,end:"latest",count:historyCount,style:"candles",granularity:seconds});
     const receivedAt=Math.floor(Date.now()/1000);
     const raw=Array.isArray(d.candles)?d.candles:[];
     const mapped=raw.map((x:any)=>({epoch:Number(x.epoch),open:Number(x.open),high:Number(x.high),low:Number(x.low),close:Number(x.close)}));
     // Validate only fully closed candles: a still-forming candle is intentionally excluded from analysis.
     const normalized=normalizeCandleSeries(mapped,seconds,receivedAt,100,2);
     const c=normalized.analysisCandles,allCandles=normalized.candles;
     if(normalized.valid){good++;if(normalized.gapCount){candleGapFrames++;candleGapIntervals+=normalized.gapCount;}}
     else if(normalized.reason==="insufficient")historyShort.add(m.symbol+":"+tf);
     else if(normalized.reason==="insufficient_contiguous")historyContiguousShort.add(m.symbol+":"+tf);
     else {historyInvalid.add(m.symbol+":"+tf);if(historyInvalidSamples.length<30)historyInvalidSamples.push({symbol:m.symbol,timeframe:tf,reason:normalized.reason,invalid_count:normalized.invalidCount,boundary_invalid_count:normalized.boundaryInvalidCount,candle_count:normalized.candles.length,analysis_candle_count:normalized.analysisCandles.length,gap_count:normalized.gapCount});}
     if(normalized.boundaryInvalidCount)historyBoundaryRows.add(m.symbol+":"+tf);
     histories.set(m.symbol+":"+tf,c);
     if(normalized.valid||normalized.reason==="insufficient_contiguous")for(const x of allCandles)candles.push({symbol:m.symbol,timeframe:tf,candle_at:new Date(x.epoch*1000).toISOString(),open:x.open,high:x.high,low:x.low,close:x.close});
    }catch{bad++;historyFailed.add(m.symbol+":"+tf);}
   }

   // The quote is deliberately fetched after this market's OHLC requests to avoid stale entry prices.
   try{
    const d=await ask({ticks:m.symbol});
    const quote=Number(d.tick?.quote),epoch=Number(d.tick?.epoch),tickNow=Math.floor(Date.now()/1000);
    if(Number.isFinite(quote)&&quote>0&&Number.isSafeInteger(epoch)&&epoch>0&&tickNow-epoch<=15&&epoch<=tickNow+2){
     ticks.set(m.symbol,{quote,epoch});tickOk++;
    }else{tickBad++;tickMissing.add(m.symbol);}
   }catch{tickBad++;tickMissing.add(m.symbol);}

   const tick=ticks.get(m.symbol);
   for(const [tf,seconds] of frames){
    const c=histories.get(m.symbol+":"+tf)||[];
    if(c.length<100||historyShort.has(m.symbol+":"+tf)||historyContiguousShort.has(m.symbol+":"+tf)||historyInvalid.has(m.symbol+":"+tf))continue;
    const regime=classifyMarketRegime(c,50);regimeDistribution[regime.label]=(regimeDistribution[regime.label]||0)+1;
    if(regime.label==="INSUFFICIENT_DATA"||regime.label==="HIGH_VOLATILITY"||regime.label==="TRANSITION")continue;
    const evaluationNow=Math.floor(Date.now()/1000);
    if(!tick||evaluationNow-tick.epoch>15||tick.epoch>evaluationNow+2){tickStaleFrames.add(m.symbol+":"+tf);continue;}
    const currentCandleStart=Math.floor(tick.epoch/seconds)*seconds;
    const v=c.map((x:any)=>x.close),k=v.length-1,p=k-1,a=atr(c)[k];
    if(c[k].epoch+seconds!==currentCandleStart)continue;
    if(!Number.isFinite(a)||a<=0||Math.abs(tick.quote-v[k])>a*.25)continue;
    const e20=ema(v,20),e50=ema(v,50),rv=rsi(v);
    const add=(strategy:string,direction:string|null,why:string[])=>{
     if(!direction)return;
     const regimeAllowed=strategy==="EMA Trend Pullback"?(direction==="long"?regime.label==="TREND_UP":regime.label==="TREND_DOWN"):regime.label==="RANGE";
     if(!regimeAllowed||regime.confidence<0.5)return;
     const up=direction==="long";
     const structure=c.slice(Math.max(0,k-20),k);
     if(structure.length<10)return;
     const swingLow=Math.min(...structure.map((x:any)=>x.low));
     const swingHigh=Math.max(...structure.map((x:any)=>x.high));
     const stopLoss=up?Math.min(tick.quote-a*1.2,swingLow-a*.15):Math.max(tick.quote+a*1.2,swingHigh+a*.15);
     const riskDistance=Math.abs(tick.quote-stopLoss);
     if(!Number.isFinite(riskDistance)||riskDistance<a*1.2||riskDistance>a*3)return;
     const structuralDistance=up?swingHigh-tick.quote:tick.quote-swingLow;
     const referenceDistance=structuralDistance>0?structuralDistance:riskDistance*2;
     const rewardDistance=Math.max(riskDistance*1.8,Math.min(riskDistance*3,referenceDistance));
     const takeProfit=up?tick.quote+rewardDistance:tick.quote-rewardDistance;
     if(stopLoss<=0||takeProfit<=0)return;
     signals.push({scan_id:run.id,symbol:m.symbol,market_name:m.name,timeframe:tf,strategy,direction,entry:tick.quote,stop_loss:stopLoss,take_profit:takeProfit,candle_at:new Date(currentCandleStart*1000).toISOString(),rationale:[...why,"Résolution à partir de la bougie complète suivante pour éviter le biais intrabougie","Régime : "+regime.label+" (confiance "+(regime.confidence*100).toFixed(0)+"%)","SL derrière le swing récent avec marge ATR","TP structurel entre 1,8R et 3R"],market_regime:regime.label,regime_confidence:regime.confidence,regime_metrics:{realizedVolatilityPercent:regime.realizedVolatilityPercent,directionalEfficiency:regime.directionalEfficiency,trendStrengthPercent:regime.trendStrengthPercent,atrPercent:regime.atrPercent,observations:regime.observations},status:"CANDIDATE_ONLY"});
    };
    add("EMA Trend Pullback",e20[k]>e50[k]&&v[p]<=e20[p]&&v[k]>e20[k]&&c[k].low<=e20[k]?"long":e20[k]<e50[k]&&v[p]>=e20[p]&&v[k]<e20[k]&&c[k].high>=e20[k]?"short":null,["EMA20/50","Pullback EMA20"]);
    add("RSI Reversal",rv[k]<25&&v[k]>c[p].high?"long":rv[k]>75&&v[k]<c[p].low?"short":null,["RSI extreme et confirmation"]);
    const bands=(i:number,s:number)=>{const w:number[]=v.slice(i-19,i+1),mid=w.reduce((x:number,y:number)=>x+y,0)/20,sd=Math.sqrt(w.reduce((x:number,y:number)=>x+(y-mid)**2,0)/20);return mid+s*2*sd;};
    add("Bollinger Re-entry",v[p]<bands(p,-1)&&v[k]>bands(k,-1)?"long":v[p]>bands(p,1)&&v[k]<bands(k,1)?"short":null,["Reintegration Bollinger"]);
    const hi=Math.max(...c.slice(k-20,k).map((x:any)=>x.high)),lo=Math.min(...c.slice(k-20,k).map((x:any)=>x.low));
    add("Donchian Breakout",v[k]>hi?"long":v[k]<lo?"short":null,["Cassure Donchian 20"]);
    const mom=v[k]-v[k-3];add("Momentum Expansion",mom>a*1.2?"long":mom< -a*1.2?"short":null,["Momentum > 1.2 ATR"]);
    for(const strategy of variantStrategies.filter(s=>s.parameters?.variant_lab===true&&s.parameters?.symbol===m.symbol&&s.parameters?.timeframe===tf)){
     const family=String(strategy.family) as DiscoveryFamily;
     if(!["EMA_TREND","RSI_REVERSAL","BREAKOUT"].includes(family))continue;
     const variant=evaluateLatestDiscoverySignal({family,parameters:strategy.parameters as Record<string,number|string>,candles:c,timeframeSeconds:seconds});
     if(!variant||regime.confidence<0.5)continue;
     const allowed=family==="RSI_REVERSAL"?regime.label==="RANGE":variant.direction==="long"?regime.label==="TREND_UP":regime.label==="TREND_DOWN";
     if(!allowed)continue;
     const up=variant.direction==="long",entry=tick.quote,risk=variant.risk;
     const stopLoss=up?entry-risk:entry+risk,takeProfit=up?entry+risk*variant.rewardRisk:entry-risk*variant.rewardRisk;
     if(risk<a*1.2||risk>a*3||stopLoss<=0||takeProfit<=0||!Number.isFinite(stopLoss)||!Number.isFinite(takeProfit))continue;
     signals.push({scan_id:run.id,symbol:m.symbol,market_name:m.name,timeframe:tf,strategy:strategy.strategy_key,direction:variant.direction,
      entry,stop_loss:stopLoss,take_profit:takeProfit,candle_at:new Date(currentCandleStart*1000).toISOString(),
      rationale:["Variante autonome "+String(strategy.parameters.variant_id),"Famille "+family,"Entrée au tick Deriv frais",
       "Régime "+regime.label+" · confiance "+(regime.confidence*100).toFixed(0)+"%",
       "La résolution commence à la prochaine bougie complète."],
      market_regime:regime.label,regime_confidence:regime.confidence,
      regime_metrics:{realizedVolatilityPercent:regime.realizedVolatilityPercent,directionalEfficiency:regime.directionalEfficiency,
       trendStrengthPercent:regime.trendStrengthPercent,atrPercent:regime.atrPercent,observations:regime.observations},status:"CANDIDATE_ONLY"});
    }
   }
   const heartbeat=await rest("rpc/heartbeat_deriv_scan",{method:"POST",body:JSON.stringify({p_lease_token:leaseToken})});
   if(heartbeat!==true)throw new Error("Lease Deriv perdu : arrêt du scan pour éviter une exécution concurrente.");
  }
  for(let i=0;i<candles.length;i+=200)await rest("deriv_market_candles?on_conflict=symbol,timeframe,candle_at",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=minimal"},body:JSON.stringify(candles.slice(i,i+200))});
  for(let i=0;i<signals.length;i+=100)await rest("deriv_strategy_candidates?on_conflict=scan_id,symbol,timeframe,strategy,candle_at",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=minimal"},body:JSON.stringify(signals.slice(i,i+100))});
  const tickUnusable=new Set(resolved.filter(m=>tickMissing.has(m.symbol)||!ticks.get(m.symbol)).map(m=>m.symbol));
   const tasksTotal=resolved.length*25,tasksFailed=resolved.reduce((total,m)=>total+frames.filter(([tf])=>tickUnusable.has(m.symbol)||tickStaleFrames.has(m.symbol+":"+tf)||historyFailed.has(m.symbol+":"+tf)||historyInvalid.has(m.symbol+":"+tf)).length*5,0);
   const failureRatio=tasksTotal>0?tasksFailed/tasksTotal:1;
   const status=resolved.length===0||tasksFailed>=tasksTotal?"failed":failureRatio>=0.1?"partial":"completed";
  await rest("deriv_scan_runs?id=eq."+run.id,{method:"PATCH",body:JSON.stringify({status,completed_at:new Date().toISOString(),markets_scanned:resolved.length,tasks_total:tasksTotal,tasks_failed:tasksFailed,candidates_saved:signals.length,metadata:{markets_resolved:resolved.length,markets_skipped:uniqueMarkets.length-resolved.length,history_requests_ok:good,history_requests_failed:bad,tick_requests_ok:tickOk,tick_requests_failed:tickBad,tick_unusable:tickUnusable.size,tick_stale_timeframes:tickStaleFrames.size,history_series_insufficient:historyShort.size,history_series_insufficient_contiguous:historyContiguousShort.size,history_series_invalid:historyInvalid.size,history_series_invalid_samples:historyInvalidSamples,history_series_boundary_rows_ignored:historyBoundaryRows.size,candle_gap_frames:candleGapFrames,candle_gap_intervals:candleGapIntervals,session_gaps_are_nonfatal:true,task_failure_ratio:failureRatio,minor_quality_skips_nonfatal:true,history_series_boundary_rows_ignored_by_timeframe:Object.fromEntries(frames.map(([tf])=>[tf,resolved.filter(m=>historyBoundaryRows.has(m.symbol+":"+tf)).length])),history_series_insufficient_by_timeframe:Object.fromEntries(frames.map(([tf])=>[tf,resolved.filter(m=>historyShort.has(m.symbol+":"+tf)).length])),history_series_insufficient_contiguous_by_timeframe:Object.fromEntries(frames.map(([tf])=>[tf,resolved.filter(m=>historyContiguousShort.has(m.symbol+":"+tf)).length])),market_regime_distribution:regimeDistribution,history_series_invalid_by_timeframe:Object.fromEntries(frames.map(([tf])=>[tf,resolved.filter(m=>historyInvalid.has(m.symbol+":"+tf)).length])),tick_stale_by_timeframe:Object.fromEntries(frames.map(([tf])=>[tf,resolved.filter(m=>tickStaleFrames.has(m.symbol+":"+tf)).length])),history_candles_requested:{M1:5000,M15:3000,H1:1000,H4:300,D1:1000},history_retention_days:365,timeframes:frames.map(x=>x[0]),strategies_base:5,variant_strategies:variantStrategies.filter(s=>s.parameters?.variant_lab===true).length,candidate_only:true,dynamic_catalogue:true,market_catalogue_total:uniqueMarkets.length,market_offset:marketOffset,next_market_cursor:nextCursor}})});
  const engineHealth=getMarketScanHealth(tasksFailed,tasksTotal);
  await rest("autonomous_engine_state?engine_id=eq.DERIV",{method:"PATCH",body:JSON.stringify({settings:{...(engineState.settings||{}),deriv_market_cursor:nextCursor},status:engineHealth.status,last_completed_at:new Date().toISOString(),last_error:engineHealth.lastError,updated_at:new Date().toISOString()})});
  await rest("deriv_market_candles?candle_at=lt."+encodeURIComponent(new Date(Date.now()-365*86400000).toISOString()),{method:"DELETE"});
  await rest("deriv_scan_runs?started_at=lt."+encodeURIComponent(new Date(Date.now()-30*86400000).toISOString()),{method:"DELETE"});
  return Response.json({status,scan_id:run.id,markets_resolved:resolved.length,markets_skipped:uniqueMarkets.length-resolved.length,history_requests_ok:good,history_requests_failed:bad,evaluations:resolved.length*25,candidates:signals.length});
 } catch(e){await rest("deriv_scan_runs?id=eq."+run.id,{method:"PATCH",body:JSON.stringify({status:"failed",completed_at:new Date().toISOString(),metadata:{error:String(e)}})}).catch(()=>{});await rest("autonomous_engine_state?engine_id=eq.DERIV",{method:"PATCH",body:JSON.stringify({status:"degraded",last_error:String(e),updated_at:new Date().toISOString()})}).catch(()=>{});return Response.json({error:String(e)},{status:500});}
 finally{await rest("rpc/release_deriv_scan",{method:"POST",body:JSON.stringify({p_lease_token:leaseToken})}).catch(()=>false);ws.close();}
});