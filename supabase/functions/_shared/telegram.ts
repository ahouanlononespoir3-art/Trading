import "jsr:@supabase/functions-js/edge-runtime.d.ts";
export type TelegramEngine = "DERIV" | "QUANT_1";
export async function sendTelegramNotification(input:{
 engineId:TelegramEngine;eventType:string;eventKey:string;message:string;
}):Promise<{status:"sent"|"duplicate"|"blocked_config"|"failed"|"unavailable";error?:string}>{
 const base=Deno.env.get("SUPABASE_URL")||"",serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!base||!serviceKey)return {status:"unavailable",error:"Supabase service configuration missing"};
 const headers={apikey:serviceKey,Authorization:"Bearer "+serviceKey,"Content-Type":"application/json"};
 const rest=async(path:string,init:RequestInit={})=>{
  const response=await fetch(base+"/rest/v1/"+path,{...init,headers:{...headers,...(init.headers||{})},cache:"no-store"});
  const body=await response.text();
  if(!response.ok)throw new Error("notification log HTTP "+response.status);
  return body?JSON.parse(body):null;
 };
 const filter="engine_id=eq."+encodeURIComponent(input.engineId)+"&event_type=eq."+encodeURIComponent(input.eventType)+"&event_key=eq."+encodeURIComponent(input.eventKey);
 try{
  const rows=await rest("telegram_notification_events?select=id,status,attempts&"+filter+"&limit=1") as any[];
  let id:string,attempts=1;
  if(rows.length){
   if(rows[0].status==="sent")return {status:"duplicate"};
   id=rows[0].id;attempts=Number(rows[0].attempts||0)+1;
   await rest("telegram_notification_events?id=eq."+encodeURIComponent(id),{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status:"queued",attempts,error_message:null,message:input.message.slice(0,4000)})});
  }else{
   const inserted=await rest("telegram_notification_events",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify([{engine_id:input.engineId,event_type:input.eventType,event_key:input.eventKey,message:input.message.slice(0,4000),status:"queued",attempts:1}])});
   id=inserted?.[0]?.id;
   if(!id)return {status:"failed",error:"notification event was not created"};
  }
  const token=Deno.env.get("TELEGRAM_BOT_TOKEN")||"",chatId=Deno.env.get("TELEGRAM_CHAT_ID")||"";
  if(!token||!chatId){
   await rest("telegram_notification_events?id=eq."+encodeURIComponent(id),{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status:"blocked_config",error_message:"TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not configured"})});
   return {status:"blocked_config"};
  }
  try{
   const response=await fetch("https://api.telegram.org/bot"+token+"/sendMessage",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({chat_id:chatId,text:input.message.slice(0,4000),disable_web_page_preview:true}),
    signal:AbortSignal.timeout(10000),
  });
   const result=await response.json();
   if(!response.ok||result?.ok!==true)throw new Error(String(result?.description||"Telegram delivery failed").slice(0,180));
   await rest("telegram_notification_events?id=eq."+encodeURIComponent(id),{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status:"sent",telegram_message_id:result.result?.message_id??null,sent_at:new Date().toISOString(),error_message:null})});
   return {status:"sent"};
  }catch(error){
   const message=String(error).slice(0,180);
   await rest("telegram_notification_events?id=eq."+encodeURIComponent(id),{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status:"failed",error_message:message})});
   return {status:"failed",error:message};
  }
 }catch(error){return {status:"failed",error:String(error).slice(0,180)};}
}
