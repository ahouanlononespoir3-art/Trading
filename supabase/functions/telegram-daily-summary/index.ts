import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { sendTelegramNotification } from "../_shared/telegram.ts";
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return Response.json({error:"POST requis"},{status:405});
 const base=Deno.env.get("SUPABASE_URL")||"",key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!base||!key)return Response.json({error:"Configuration absente"},{status:500});
 const headers={apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"};
 const auth=await fetch(base+"/rest/v1/rpc/verify_deriv_worker_secret",{method:"POST",headers,body:JSON.stringify({candidate:req.headers.get("x-worker-secret")||""})});
 if(!auth.ok||await auth.json()!==true)return Response.json({error:"Non autorisé"},{status:401});
 const rest=async(path:string)=>{
  const response=await fetch(base+"/rest/v1/"+path,{headers,cache:"no-store"});
  const body=await response.text();if(!response.ok)throw new Error("DB "+response.status+" "+body.slice(0,200));
  return body?JSON.parse(body):null;
 };
 const now=new Date(),day=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate())).toISOString();
 const results=[];
 for(const engineId of ["DERIV","QUANT_1"] as const){
  const [portfolio,open,closed,snapshot,state,strategies]=await Promise.all([
   rest("virtual_portfolios?engine_id=eq."+engineId+"&select=initial_capital,realized_pnl,currency&limit=1"),
   rest("virtual_positions?engine_id=eq."+engineId+"&status=eq.OPEN&select=id"),
   rest("virtual_positions?engine_id=eq."+engineId+"&status=in.%28CLOSED_TP%2CCLOSED_SL%2CCLOSED_OTHER%29&closed_at=gte."+encodeURIComponent(day)+"&select=realized_pnl,close_reason"),
   rest("virtual_portfolio_equity_snapshots?engine_id=eq."+engineId+"&select=equity,drawdown_percent,currency&order=captured_minute.desc&limit=1"),
   rest("autonomous_engine_state?engine_id=eq."+engineId+"&select=status,last_error&limit=1"),
   rest("autonomous_strategies?engine_id=eq."+engineId+"&select=status")
  ]);
  const p=portfolio?.[0],s=snapshot?.[0],st=state?.[0];
  const dailyPnl=(closed||[]).reduce((sum:any,row:any)=>sum+Number(row.realized_pnl||0),0);
  const currency=p?.currency||s?.currency||"USD";
  const message=[
   "BILAN QUOTIDIEN · "+engineId,
   "Date UTC : "+day.slice(0,10),
   "État du moteur : "+(st?.status||"inconnu"),
   "Équité virtuelle : "+Number(s?.equity??(Number(p?.initial_capital||0)+Number(p?.realized_pnl||0))).toFixed(2)+" "+currency,
   "P/L réalisé aujourd'hui : "+dailyPnl.toFixed(2)+" "+currency,
   "Positions clôturées : "+(closed?.length||0),
   "Positions ouvertes : "+(open?.length||0),
   "Drawdown observé : "+Number(s?.drawdown_percent||0).toFixed(2)+"%",
   "Stratégies découvertes : "+(strategies||[]).filter((x:any)=>x.status==="discovered").length,
   "Stratégies en paper : "+(strategies||[]).filter((x:any)=>x.status==="paper").length,
   "Stratégies actives : "+(strategies||[]).filter((x:any)=>x.status==="active").length,
   "Stratégies suspendues : "+(strategies||[]).filter((x:any)=>x.status==="suspended").length,
   st?.last_error?"Dernière anomalie : "+String(st.last_error).slice(0,180):"Aucune anomalie récente signalée",
   "Simulation uniquement · aucun ordre réel."
  ].join("\n");
  const notification=await sendTelegramNotification({engineId,eventType:"daily_summary",eventKey:day.slice(0,10),message});
  results.push({engine:engineId,notification,open_positions:open?.length||0,closed_today:closed?.length||0});
 }
 return Response.json({status:"completed",day_utc:day,results});
});
