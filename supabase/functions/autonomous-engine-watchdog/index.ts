import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { sendTelegramNotification } from "../_shared/telegram.ts";
type Engine="DERIV"|"QUANT_1";
type State={engine_id:Engine;enabled:boolean;status:string;last_started_at:string|null;last_completed_at:string|null;last_error:string|null};
type Run={id:string;status:string;started_at:string;completed_at:string|null;tasks_failed:number;metadata:Record<string,unknown>};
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
 const rest=async(path:string,init:RequestInit={})=>{const r=await fetch(base+"/rest/v1/"+path,{...init,headers:{...headers,...(init.headers||{})}});const t=await r.text();if(!r.ok)throw new Error("DB "+r.status+" "+t.slice(0,220));return t?JSON.parse(t):null;};
 const now=Date.now(),results:any[]=[];
 for(const policy of POLICIES){
  const states=await rest("autonomous_engine_state?engine_id=eq."+policy.engine+"&select=engine_id,enabled,status,last_started_at,last_completed_at,last_error");
  const state=(states as State[])[0];if(!state||!state.enabled){results.push({engine:policy.engine,status:"disabled"});continue;}
  const runFilter=policy.engine==="QUANT_1"?"&engine_id=eq.QUANT_1":"";
  const runs=await rest(policy.table+"?select=id,status,started_at,completed_at,tasks_failed,metadata"+runFilter+"&order=started_at.desc&limit=1") as Run[];
  const run=runs[0];
  const startedCandidates=[Date.parse(state.last_started_at||""),Date.parse(run?.started_at||"")].filter(Number.isFinite);
  const completedCandidates=[Date.parse(state.last_completed_at||""),Date.parse(run?.completed_at||"")].filter(Number.isFinite);
  const started=startedCandidates.length?Math.max(...startedCandidates):NaN;
  const completed=completedCandidates.length?Math.max(...completedCandidates):NaN;
  const lastActivity=Math.max(started,completed);
  const runningTooLong=(run?.status==="running"||(state.status==="running"&&(!Number.isFinite(completed)||completed<started)))&&Number.isFinite(started)&&now-started>20*60_000;
  const stale=!Number.isFinite(lastActivity)||now-lastActivity>policy.staleMinutes*60_000;
  let nextStatus=state.status,nextError=state.last_error;
  if(runningTooLong||stale){
   nextStatus="degraded";
   nextError=runningTooLong?"Tâche bloquée détectée par la surveillance autonome.": "Aucune exécution terminée dans le délai de surveillance.";
  }else if(run&&run.status==="completed"&&Number(run.tasks_failed||0)===0){
   nextStatus="idle";nextError=null;
  }else if(run&&(run.status==="partial"||Number(run.tasks_failed||0)>0)){
   nextStatus="degraded";nextError="Dernière exécution partielle : "+Number(run.tasks_failed||0)+" tâche(s) en échec.";
  }
  if(nextStatus!==state.status||nextError!==state.last_error){
   await rest("autonomous_engine_state?engine_id=eq."+policy.engine,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status:nextStatus,last_error:nextError,updated_at:new Date(now).toISOString()})});
  }
  results.push({engine:policy.engine,status:nextStatus,last_run:run?.status||"missing",tasks_failed:Number(run?.tasks_failed||0),stale,running_too_long:runningTooLong,incident_code:incidentCode,incident_log_error:incidentLogError});
 }
 return Response.json({status:results.some(x=>x.status==="degraded")?"degraded":"completed",checked_at:new Date(now).toISOString(),engines:results,automatic_restart:"Les planifications existantes relancent les cycles suivants; aucune tâche active n'est dupliquée.",live_orders:false});
});