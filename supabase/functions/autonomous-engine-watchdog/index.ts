import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { sendTelegramNotification } from "../_shared/telegram.ts";
type Engine="DERIV"|"QUANT_1";
type State={engine_id:Engine;enabled:boolean;status:string;last_started_at:string|null;last_completed_at:string|null;last_error:string|null};
type Run={id:string;status:string;started_at:string;completed_at:string|null;tasks_failed:number;tasks_total:number;metadata:Record<string,unknown>};
type DerivLease={last_started_at:string|null;lease_expires_at:string|null};
const POLICIES:{engine:Engine;table:string;intervalMinutes:number;staleMinutes:number}[]=[
 {engine:"DERIV",table:"deriv_scan_runs",intervalMinutes:10,staleMinutes:25},
 {engine:"QUANT_1",table:"autonomous_research_runs",intervalMinutes:15,staleMinutes:35}
];
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return Response.json({error:"POST requis"},{status:405});
 const base=Deno.env.get("SUPABASE_URL")||"",key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!base||!key)return Response.json({error:"Configuration absente"},{status:500});
 const headers={apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"};
 const auth=await fetch(base+"/rest/v1/rpc/verify_deriv_worker_secret",{method:"POST",headers,body:JSON.stringify({candidate:req.headers.get("x-worker-secret")||""})});
 if(!auth.ok||await auth.json()!==true)return Response.json({error:"Non autorisé"},{status:401});
 const rest=async(path:string,init:RequestInit={})=>{
  const r=await fetch(base+"/rest/v1/"+path,{...init,headers:{...headers,...(init.headers||{})},cache:"no-store"});
  const t=await r.text();if(!r.ok)throw new Error("DB "+r.status+" "+t.slice(0,220));return t?JSON.parse(t):null;
 };
 const now=Date.now(),results:any[]=[];
 for(const policy of POLICIES){
  const states=await rest("autonomous_engine_state?engine_id=eq."+policy.engine+"&select=engine_id,enabled,status,last_started_at,last_completed_at,last_error");
  const state=(states as State[])[0];
  if(!state||!state.enabled){results.push({engine:policy.engine,status:"disabled"});continue;}
  if(state.status==="paused"){results.push({engine:policy.engine,status:"paused"});continue;}
  const runFilter=policy.engine==="QUANT_1"?"&engine_id=eq.QUANT_1":"";
  const runs=await rest(policy.table+"?select=id,status,started_at,completed_at,tasks_failed,tasks_total,metadata"+runFilter+"&order=started_at.desc&limit=1") as Run[];
  const run=runs[0];
  const leases=policy.engine==="DERIV"?await rest("deriv_worker_state?id=eq.1&select=last_started_at,lease_expires_at") as DerivLease[]:[];
  const lease=leases[0];
  const leaseActive=policy.engine==="DERIV"&&Date.parse(lease?.lease_expires_at||"")>now;
  const startedValues=[Date.parse(state.last_started_at||""),Date.parse(run?.started_at||""),Date.parse(lease?.last_started_at||"")].filter(Number.isFinite);
  const completedValues=[Date.parse(state.last_completed_at||""),Date.parse(run?.completed_at||"")].filter(Number.isFinite);
  const started=startedValues.length?Math.max(...startedValues):NaN;
  const completed=completedValues.length?Math.max(...completedValues):NaN;
  const lastActivity=Math.max(started,completed);
  const runningTooLong=!leaseActive&&(run?.status==="running"||(state.status==="running"&&(!Number.isFinite(completed)||completed<started)))&&Number.isFinite(started)&&now-started>20*60_000;
  const stale=!Number.isFinite(lastActivity)||now-lastActivity>policy.staleMinutes*60_000;
  const failureRatio=run&&Number(run.tasks_total)>0?Number(run.tasks_failed||0)/Number(run.tasks_total):Number(run?.tasks_failed||0)>0?1:0;
  let nextStatus=state.status,nextError=state.last_error;
  if(runningTooLong||stale){nextStatus="degraded";nextError=runningTooLong?"Tâche bloquée détectée par la surveillance autonome.":"Aucune exécution récente dans le délai de surveillance.";}
  else if(run?.status==="running"){nextStatus="running";nextError=null;}
  else if(run&&run.status!=="failed"&&failureRatio<0.1){nextStatus="idle";nextError=null;}
  else if(run&&(run.status==="failed"||failureRatio>=0.1)){nextStatus="degraded";nextError=run.status==="failed"?"Dernière exécution en échec.":"Dernière exécution dégradée : "+Number(run.tasks_failed||0)+" tâche(s) en échec sur "+Number(run.tasks_total||0)+" ("+(failureRatio*100).toFixed(1)+"%).";}
  let incidentCode:string|null=null,incidentLogError:string|null=null;
  if(nextStatus==="degraded"){
   incidentCode=runningTooLong?"cycle_stalled":stale?"cycle_stale":run?.status==="failed"?"cycle_failed":failureRatio>=0.1?"cycle_partial":"engine_degraded";
   try{
    await rest("rpc/record_autonomous_engine_incident",{method:"POST",body:JSON.stringify({p_engine_id:policy.engine,p_code:incidentCode,p_severity:runningTooLong||stale?"critical":"warning",p_message:nextError||"Moteur en état dégradé.",p_details:{run_id:run?.id||null,run_status:run?.status||"missing",tasks_failed:Number(run?.tasks_failed||0),tasks_total:Number(run?.tasks_total||0),failure_ratio:failureRatio,running_too_long:runningTooLong,stale}})});
    await sendTelegramNotification({engineId:policy.engine,eventType:"engine_degraded",eventKey:incidentCode+":"+(run?.id||"missing"),message:"MOTEUR DÉGRADÉ · "+policy.engine+"\nIncident : "+incidentCode+"\nDétail : "+(nextError||"Surveillance autonome")+"\nTâches en échec : "+Number(run?.tasks_failed||0)+"/"+Number(run?.tasks_total||0)+" ("+(failureRatio*100).toFixed(1)+"%)"});
   }catch(error){incidentLogError=String(error).slice(0,180);}
  }else if(nextStatus==="idle"){
   for(const code of ["cycle_stalled","cycle_stale","cycle_failed","cycle_partial","engine_degraded"]){
    try{
     const resolved=await rest("rpc/resolve_autonomous_engine_incident",{method:"POST",body:JSON.stringify({p_engine_id:policy.engine,p_code:code,p_details:{recovered_at:new Date(now).toISOString(),last_run_status:run?.status||"missing"}})});
     if(Number(resolved)>0)await sendTelegramNotification({engineId:policy.engine,eventType:"engine_recovered",eventKey:code+":"+(run?.id||"missing"),message:"MOTEUR RÉTABLI · "+policy.engine+"\nIncident résolu : "+code+"\nDernière exécution : "+(run?.status||"indisponible")});
    }catch(error){incidentLogError=String(error).slice(0,180);}
   }
  }
  if(nextStatus!==state.status||nextError!==state.last_error){
   await rest("autonomous_engine_state?engine_id=eq."+policy.engine,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status:nextStatus,last_error:nextError,updated_at:new Date(now).toISOString()})});
  }
  results.push({engine:policy.engine,status:nextStatus,last_run:run?.status||"missing",tasks_failed:Number(run?.tasks_failed||0),tasks_total:Number(run?.tasks_total||0),failure_ratio:failureRatio,stale,running_too_long:runningTooLong,incident_code:incidentCode,incident_log_error:incidentLogError});
 }
 return Response.json({status:results.some(x=>x.status==="degraded")?"degraded":"completed",checked_at:new Date(now).toISOString(),engines:results,automatic_restart:"Les planifications existantes reprennent les cycles suivants; aucun traitement encore actif n'est relancé.",live_orders:false});
});
