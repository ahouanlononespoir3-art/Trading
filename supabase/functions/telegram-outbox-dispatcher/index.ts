import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { sendClaimedTelegramNotification } from "../_shared/telegram.ts";
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return Response.json({error:"POST requis"},{status:405});
 const base=Deno.env.get("SUPABASE_URL")||"",key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!base||!key)return Response.json({error:"Configuration absente"},{status:500});
 const auth=await fetch(base+"/rest/v1/rpc/verify_deriv_worker_secret",{method:"POST",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({candidate:req.headers.get("x-worker-secret")||""})});
 if(!auth.ok||await auth.json()!==true)return Response.json({error:"Non autorisé"},{status:401});
 if(!Deno.env.get("TELEGRAM_BOT_TOKEN")||!Deno.env.get("TELEGRAM_CHAT_ID"))return Response.json({status:"blocked_config",attempted:0});
 const response=await fetch(base+"/rest/v1/rpc/claim_telegram_notification_events",{method:"POST",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({p_limit:50}),cache:"no-store"});
 if(!response.ok)return Response.json({error:"Réservation de la file Telegram impossible"},{status:502});
 const events=await response.json(),results=[];
 for(const event of events){
  const result=await sendClaimedTelegramNotification({id:event.id,engineId:event.engine_id,eventType:event.event_type,eventKey:event.event_key,message:event.message});
  results.push({engine:event.engine_id,event_type:event.event_type,status:result.status});
 }

 return Response.json({status:"completed",attempted:results.length,results});
});
