import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { normalizeCandleSeries } from "../../../src/lib/engine/candle-series.ts";
import { getMarketScanHealth } from "../../../src/lib/engine/market-scan.ts";
import { classifyMarketRegime } from "../../../src/lib/engine/market-regime.ts";
import { evaluateLatestDiscoverySignal, type DiscoveryFamily } from "../../../src/lib/engine/strategy-discovery.ts";

type Candle={epoch:number;open:number;high:number;low:number;close:number};
const FRAMES=[{name:"M15",seconds:900},{name:"H1",seconds:3600},{name:"H4",seconds:14400}] as const;
const finite=(n:number)=>Number.isFinite(n)&&n>0;
function ema(values:number[],period:number){const out:number[]=[];if(values.length<period)return out;let v=values.slice(0,period).reduce((a,b)=>a+b,0)/period;out[period-1]=v;for(let i=period;i<values.length;i++){v=values[i]*2/(period+1)+v*(1-2/(period+1));out[i]=v;}return out;}
function atr(c:Candle[]){const tr=c.map((x,i)=>i?Math.max(x.high-x.low,Math.abs(x.high-c[i-1].close),Math.abs(x.low-c[i-1].close)):x.high-x.low);let v=tr.slice(0,14).reduce((a,b)=>a+b,0)/14;for(let i=14;i<tr.length;i++)v=(v*13+tr[i])/14;return v;}
function rsi(v:number[]){let gain=0,loss=0;for(let i=1;i<=14;i++){const d=v[i]-v[i-1];gain+=Math.max(0,d);loss+=Math.max(0,-d);}gain/=14;loss/=14;for(let i=15;i<v.length;i++){const d=v[i]-v[i-1];gain=(gain*13+Math.max(0,d))/14;loss=(loss*13+Math.max(0,-d))/14;}return loss===0?100:100-100/(1+gain/loss);}
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return Response.json({error:"POST requis"},{status:405});
 const base=Deno.env.get("SUPABASE_URL")||"",key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!base||!key)return Response.json({error:"Configuration absente"},{status:500});
 const headers={apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"};
 const auth=await fetch(base+"/rest/v1/rpc/verify_deriv_worker_secret",{method:"POST",headers,body:JSON.stringify({candidate:req.headers.get("x-worker-secret")||""})});
 if(!auth.ok||await auth.json()!==true)return Response.json({error:"Non autorise"},{status:401});
 const rest=async(path:string,init:RequestInit={})=>{const r=await fetch(base+"/rest/v1/"+path,{...init,headers:{...headers,...(init.headers||{})}});const t=await r.text();if(!r.ok)throw new Error("DB "+r.status+" "+t.slice(0,250));return t?JSON.parse(t):null;};
 const claimed=await rest("rpc/claim_quant1_research",{method:"POST",body:"{}"});
 if(!Array.isArray(claimed)||!claimed.length)return Response.json({status:"skipped",reason:"Moteur désactivé ou recherche déjà en cours"},{status:202});
 const run=(await rest("autonomous_research_runs",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify([{engine_id:"QUANT_1",status:"running",metadata:{worker:"quant-autonomous-research",timeframes:["M15","H1","H4"],candidate_status:"RESEARCH_ONLY"}}])}))[0];
 const variantStrategies=await rest("autonomous_strategies?engine_id=eq.QUANT_1&status=in.(discovered,paper,active)&select=strategy_key,family,version,status,parameters&limit=2000") as any[];
 const ws=new WebSocket("wss://api.derivws.com/trading/v1/options/ws/public");
 const pending=new Map<number,{resolve:(v:any)=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>}>();let rid=0;
 const ask=(payload:Record<string,unknown>)=>new Promise<any>((resolve,reject)=>{const id=++rid;const timer=setTimeout(()=>{pending.delete(id);reject(new Error("Deriv timeout"));},12000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({...payload,req_id:id}));});
  const askWithRetry=async(payload:Record<string,unknown>,attempts=2)=>{let lastError:unknown;for(let attempt=0;attempt<attempts;attempt++){try{return await ask(payload);}catch(error){lastError=error;if(attempt+1<attempts)await new Promise(resolve=>setTimeout(resolve,300*(attempt+1)));}}throw lastError instanceof Error?lastError:new Error(String(lastError));};
 try{
  await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error("Connexion Deriv timeout")),10000);ws.onopen=()=>{clearTimeout(timer);resolve();};ws.onerror=()=>{clearTimeout(timer);reject(new Error("WebSocket Deriv indisponible"));};ws.onmessage=e=>{let d:any;try{d=JSON.parse(String(e.data));}catch{return;}const id=Number(d.req_id||d.echo_req?.req_id||0),p=pending.get(id);if(!p)return;pending.delete(id);clearTimeout(p.timer);d.error?p.reject(new Error(d.error.message||"Deriv error")):p.resolve(d);};ws.onclose=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(new Error("Socket fermé"));}pending.clear();};});
  const catalog=await ask({active_symbols:"brief"});
  const all=Array.isArray(catalog.active_symbols)?catalog.active_symbols:[];
  const isSynthetic=(s:any)=>{const label=String(s.display_name||s.underlying_symbol_name||"").toLowerCase();const category=String(s.market_display_name||s.market||"").toLowerCase();return /volatility|boom|crash|step index|range break|jump index|drift switch|daily reset/.test(label)||/synthetic/.test(category);};
  const seen=new Set<string>();
  const allMarkets=all.filter((s:any)=>!s.is_trading_suspended&&isSynthetic(s)).map((s:any)=>({symbol:String(s.underlying_symbol||s.symbol||""),name:String(s.display_name||s.underlying_symbol_name||s.symbol||"")})).filter((m:any)=>m.symbol&&!seen.has(m.symbol)&&!!seen.add(m.symbol));
  const cursorRaw=Number(claimed[0]?.settings?.quant1_market_cursor||0);
  const marketOffset=allMarkets.length?((Number.isSafeInteger(cursorRaw)?cursorRaw:0)%allMarkets.length):0;
  const markets=allMarkets.length<=30?allMarkets:[...allMarkets.slice(marketOffset),...allMarkets.slice(0,marketOffset)].slice(0,30);
  const nextCursor=allMarkets.length?(marketOffset+markets.length)%allMarkets.length:0;
  const rows:any[]=[];const failedTasks:string[]=[];let scanned=0,failed=0,historyOk=0,ticksOk=0,candleGapFrames=0,candleGapIntervals=0,analysisSkipped=0;const regimeDistribution:Record<string,number>={};
  const processMarket=async(market:any)=>{
   const localRows:any[]=[];
   try{
    const historyResults=await Promise.all(FRAMES.map(frame=>askWithRetry({ticks_history:market.symbol,end:"latest",count:frame.name==="H4"?260:500,style:"candles",granularity:frame.seconds})
      .then((response:any)=>({ok:true,response})).catch((error:any)=>({ok:false,error}))));
    const tick=await ask({ticks:market.symbol});
    const quote=Number(tick.tick?.quote),epoch=Number(tick.tick?.epoch),clock=Math.floor(Date.now()/1000);
    if(!finite(quote)||!Number.isSafeInteger(epoch)||epoch<=0||clock-epoch>15||epoch>clock+2)throw new Error("Tick périmé");
    ticksOk++;
    for(let index=0;index<FRAMES.length;index++){
     const frame=FRAMES[index],result=historyResults[index];
     if("error" in result){failed++;failedTasks.push(market.symbol+":"+frame.name+":"+String(result.error||"history error").slice(0,140));continue;}
     const response=result.response;
     const rawCandles:Candle[]=(Array.isArray(response.candles)?response.candles:[]).map((x:any)=>({epoch:Number(x.epoch),open:Number(x.open),high:Number(x.high),low:Number(x.low),close:Number(x.close)} as Candle));
     const normalized=normalizeCandleSeries(rawCandles,frame.seconds,clock,100,2);
     if(!normalized.valid&&normalized.reason!=="insufficient_contiguous"){failed++;failedTasks.push(market.symbol+":"+frame.name+":"+(normalized.reason||"invalid_history")+"("+normalized.candles.length+")");continue;}
     const candles=normalized.candles,analysisCandles=normalized.analysisCandles;
     if(normalized.gapCount){candleGapFrames++;candleGapIntervals+=normalized.gapCount;}
     historyOk++;
     const persisted=candles.map(x=>({symbol:market.symbol,timeframe:frame.name,candle_at:new Date(x.epoch*1000).toISOString(),open:x.open,high:x.high,low:x.low,close:x.close}));
     for(let ci=0;ci<persisted.length;ci+=100){await rest("deriv_market_candles?on_conflict=symbol,timeframe,candle_at",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(persisted.slice(ci,ci+100))});}
     if(analysisCandles.length<100){analysisSkipped++;continue;}
     const regime=classifyMarketRegime(analysisCandles,50);regimeDistribution[regime.label]=(regimeDistribution[regime.label]||0)+1;
     if(regime.label==="INSUFFICIENT_DATA"||regime.label==="HIGH_VOLATILITY"||regime.label==="TRANSITION"){analysisSkipped++;continue;}
     const trendUp=regime.label==="TREND_UP",trendDown=regime.label==="TREND_DOWN",range=regime.label==="RANGE";
     const closes=analysisCandles.map(x=>x.close),last=closes.length-1,previous=last-1;
     const currentCandleStart=Math.floor(epoch/frame.seconds)*frame.seconds;
     if(analysisCandles[last].epoch+frame.seconds!==currentCandleStart){analysisSkipped++;continue;}
     const e20=ema(closes,20),e50=ema(closes,50),vol=atr(analysisCandles);
     if(!finite(vol)||Math.abs(quote-closes[last])>vol*.25)continue;
     const swing=analysisCandles.slice(-21,-1),swingLow=Math.min(...swing.map(x=>x.low)),swingHigh=Math.max(...swing.map(x=>x.high));
     const candidates:Array<{strategy_key:string;direction:"BUY"|"SELL";rationale:string[];risk?:number;rewardRisk?:number}>=[];
     if(trendUp&&e20[last]>e50[last]&&closes[previous]<=e20[previous]&&closes[last]>e20[last]&&analysisCandles[last].low<=e20[last])candidates.push({strategy_key:"ema20_50_pullback_v1",direction:"BUY",rationale:["EMA20 au-dessus EMA50","Pullback et clôture au-dessus EMA20"]});
     if(trendDown&&e20[last]<e50[last]&&closes[previous]>=e20[previous]&&closes[last]<e20[last]&&analysisCandles[last].high>=e20[last])candidates.push({strategy_key:"ema20_50_pullback_v1",direction:"SELL",rationale:["EMA20 sous EMA50","Pullback et clôture sous EMA20"]});
     const momentum=closes[last]-closes[Math.max(0,last-3)];
     if(trendUp&&momentum>vol*1.2)candidates.push({strategy_key:"atr_momentum_v1",direction:"BUY",rationale:["Momentum supérieur à 1,2 ATR"]});
     if(trendDown&&momentum< -vol*1.2)candidates.push({strategy_key:"atr_momentum_v1",direction:"SELL",rationale:["Momentum inférieur à -1,2 ATR"]});
     const strength=rsi(closes);
     if(range&&strength<25&&closes[last]>analysisCandles[previous].high)candidates.push({strategy_key:"rsi_reversal_v1",direction:"BUY",rationale:["RSI inférieur à 25","Confirmation par clôture"]});
     if(range&&strength>75&&closes[last]<analysisCandles[previous].low)candidates.push({strategy_key:"rsi_reversal_v1",direction:"SELL",rationale:["RSI supérieur à 75","Confirmation par clôture"]});
     for(const strategy of variantStrategies.filter(s=>s.parameters?.variant_lab===true&&s.parameters?.symbol===market.symbol&&s.parameters?.timeframe===frame.name)){
      const family=String(strategy.family) as DiscoveryFamily;
      if(!["EMA_TREND","RSI_REVERSAL","BREAKOUT"].includes(family))continue;
      const variant=evaluateLatestDiscoverySignal({family,parameters:strategy.parameters as Record<string,number|string>,candles:analysisCandles,timeframeSeconds:frame.seconds});
      if(!variant||regime.confidence<0.5)continue;
      const allowed=family==="RSI_REVERSAL"?range:variant.direction==="long"?trendUp:trendDown;
      if(!allowed)continue;
      candidates.push({strategy_key:strategy.strategy_key,direction:variant.direction==="long"?"BUY":"SELL",
       rationale:["Variante autonome "+String(strategy.parameters.variant_id),"Famille "+family,"Entrée au tick Deriv frais",
        "Régime "+regime.label+" · confiance "+(regime.confidence*100).toFixed(0)+"%"],risk:variant.risk,rewardRisk:variant.rewardRisk});
     }
     for(const candidate of candidates){
      const up=candidate.direction==="BUY",stop=candidate.risk?up?quote-candidate.risk:quote+candidate.risk:up?Math.min(quote-vol*1.5,swingLow-vol*.15):Math.max(quote+vol*1.5,swingHigh+vol*.15);
      const distance=Math.abs(quote-stop),target=candidate.risk?(up?quote+distance*(candidate.rewardRisk||1.5):quote-distance*(candidate.rewardRisk||1.5)):(up?quote+distance*2:quote-distance*2);
      if(!finite(stop)||distance<vol*1.2||distance>vol*3||!finite(target))continue;
      localRows.push({research_run_id:run.id,engine_id:"QUANT_1",symbol:market.symbol,market_name:market.name,timeframe:frame.name,strategy_key:candidate.strategy_key,direction:candidate.direction,entry:quote,stop_loss:stop,take_profit:target,candle_at:new Date(currentCandleStart*1000).toISOString(),rationale:[...candidate.rationale,"Régime : "+regime.label+" (confiance "+(regime.confidence*100).toFixed(0)+"%)","Résolution à partir de la bougie complète suivante."],market_regime:regime.label,regime_confidence:regime.confidence,regime_metrics:{realizedVolatilityPercent:regime.realizedVolatilityPercent,directionalEfficiency:regime.directionalEfficiency,trendStrengthPercent:regime.trendStrengthPercent,atrPercent:regime.atrPercent,observations:regime.observations},status:"RESEARCH_ONLY"});
     }
    }
    return {ok:true,rows:localRows,failed:0};
   }catch(error){failedTasks.push(market.symbol+":market:"+String(error).slice(0,140));return {ok:false,rows:localRows,failed:FRAMES.length,error:String(error)};}
  };
  for(let offset=0;offset<markets.length;offset+=5){
   const batch=markets.slice(offset,offset+5);
   const results=await Promise.all(batch.map(processMarket));
   for(const result of results){scanned+=result.ok?1:0;failed+=result.failed;historyOk+=0;rows.push(...result.rows);}
  }
  let saved=0;
  for(let i=0;i<rows.length;i+=100){const result=await rest("quant1_research_candidates?on_conflict=research_run_id,symbol,timeframe,strategy_key,candle_at",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=representation"},body:JSON.stringify(rows.slice(i,i+100))});saved+=Array.isArray(result)?result.length:0;}
  const status=markets.length===0||failed>=markets.length*FRAMES.length?"failed":failed?"partial":"completed";
  await rest("autonomous_research_runs?id=eq."+run.id,{method:"PATCH",body:JSON.stringify({status,completed_at:new Date().toISOString(),markets_total:allMarkets.length,markets_scanned:scanned,tasks_total:markets.length*FRAMES.length,tasks_failed:failed,candidates_generated:saved,metadata:{worker:"quant-autonomous-research",history_requests_ok:historyOk,ticks_ok:ticksOk,market_cap:30,catalogue_total:allMarkets.length,market_offset:marketOffset,next_market_cursor:nextCursor,timeframes:FRAMES.map(x=>x.name),candidate_status:"RESEARCH_ONLY",promotion_gate:"autonomous-strategy-validation",live_orders:false,candle_gap_frames:candleGapFrames,candle_gap_intervals:candleGapIntervals,analysis_skipped_quality_or_regime:analysisSkipped,market_regime_distribution:regimeDistribution,failed_task_samples:failedTasks.slice(0,30)}})});
  const engineHealth=getMarketScanHealth(failed,markets.length*FRAMES.length);
  await rest("autonomous_engine_state?engine_id=eq.QUANT_1",{method:"PATCH",body:JSON.stringify({status:engineHealth.status,settings:{...(claimed[0]?.settings||{}),quant1_market_cursor:nextCursor},last_completed_at:new Date().toISOString(),last_error:engineHealth.lastError,updated_at:new Date().toISOString()})});
  return Response.json({status,engine:"QUANT_1",markets_total:markets.length,markets_scanned:scanned,history_ok:historyOk,ticks_ok:ticksOk,candidates_saved:saved,tasks_failed:failed,candidate_status:"RESEARCH_ONLY",catalogue_total:allMarkets.length,market_offset:marketOffset,next_market_cursor:nextCursor,analysis_skipped_quality_or_regime:analysisSkipped,market_regime_distribution:regimeDistribution,failed_task_samples:failedTasks.slice(0,30)});
 }catch(error){
  await rest("autonomous_research_runs?id=eq."+run.id,{method:"PATCH",body:JSON.stringify({status:"failed",completed_at:new Date().toISOString(),metadata:{error:String(error)}})}).catch(()=>{});
  await rest("autonomous_engine_state?engine_id=eq.QUANT_1",{method:"PATCH",body:JSON.stringify({status:"degraded",last_error:String(error),last_completed_at:new Date().toISOString(),updated_at:new Date().toISOString()})}).catch(()=>{});
  return Response.json({error:String(error)},{status:500});
 }finally{ws.close();}
});
