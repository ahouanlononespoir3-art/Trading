import "jsr:@supabase/functions-js/edge-runtime.d.ts";
export type TelegramEngine="DERIV"|"QUANT_1";
type Input={engineId:TelegramEngine;eventType:string;eventKey:string;message:string};
type Result={status:"sent"|"duplicate"|"blocked_config"|"failed"|"unavailable";error?:string};
function context(){
 const base=Deno.env.get("SUPABASE_URL")||"",key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 const headers={apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"};
 return {base,key,headers};
}
async function patchEvent(id:string,patch:Record<string,unknown>){
 const {base,headers}=context();
 const response=await fetch(base+"/rest/v1/telegram_notification_events?id=eq."+encodeURIComponent(id),{
  method:"PATCH",headers:{...headers,Prefer:"return=minimal"},body:JSON.stringify({...patch,locked_at:null}),cache:"no-store"
 });
 if(!response.ok)throw new Error("notification log HTTP "+response.status);
}
async function deliver(id:string,message:string):Promise<Result>{
 const {base,key}=context();
 if(!base||!key)return {status:"unavailable"};
 const token=Deno.env.get("TELEGRAM_BOT_TOKEN")||"",chatId=Deno.env.get("TELEGRAM_CHAT_ID")||"";
 if(!token||!chatId){
  await patchEvent(id,{status:"blocked_config",error_message:"TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not configured"});
  return {status:"blocked_config"};
 }
 try{
  const response=await fetch("https://api.telegram.org/bot"+token+"/sendMessage",{
   method:"POST",headers:{"Content-Type":"application/json"},
   body:JSON.stringify({chat_id:chatId,text:message.slice(0,4000),disable_web_page_preview:true}),
   signal:AbortSignal.timeout(10000)
  });
  const result=await response.json();
  if(!response.ok||result?.ok!==true)throw new Error(String(result?.description||"Telegram delivery failed").slice(0,180));
  await patchEvent(id,{status:"sent",telegram_message_id:result.result?.message_id??null,sent_at:new Date().toISOString(),error_message:null});
  return {status:"sent"};
 }catch(error){
  const reason=String(error).slice(0,180);
  await patchEvent(id,{status:"failed",error_message:reason});
  return {status:"failed",error:reason};
 }
}
export async function sendClaimedTelegramNotification(input:Input&{id:string}):Promise<Result>{
 return deliver(input.id,input.message);
}
export async function sendTelegramNotification(input:Input):Promise<Result>{
 const {base,key,headers}=context();
 if(!base||!key)return {status:"unavailable",error:"Supabase service configuration missing"};
 const filter="engine_id=eq."+encodeURIComponent(input.engineId)+"&event_type=eq."+encodeURIComponent(input.eventType)+"&event_key=eq."+encodeURIComponent(input.eventKey);
 try{
  const read=await fetch(base+"/rest/v1/telegram_notification_events?select=id,status,attempts&"+filter+"&limit=1",{headers,cache:"no-store"});
  if(!read.ok)throw new Error("notification lookup HTTP "+read.status);
  const rows=await read.json() as any[],token=Deno.env.get("TELEGRAM_BOT_TOKEN")||"",chatId=Deno.env.get("TELEGRAM_CHAT_ID")||"";
  if(!token||!chatId){
   if(rows.length){
    if(rows[0].status==="sent"||rows[0].status==="sending")return {status:"duplicate"};
    await patchEvent(rows[0].id,{status:"blocked_config",error_message:"TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not configured"});
   }else{
    const insert=await fetch(base+"/rest/v1/telegram_notification_events",{method:"POST",headers:{...headers,Prefer:"return=minimal"},
     body:JSON.stringify([{engine_id:input.engineId,event_type:input.eventType,event_key:input.eventKey,message:input.message.slice(0,4000),status:"blocked_config",attempts:0}]),cache:"no-store"});
    if(!insert.ok&&insert.status!==409)throw new Error("notification outbox HTTP "+insert.status);
   }
   return {status:"blocked_config"};
  }
  let id:string;
  if(rows.length){
   if(rows[0].status==="sent"||rows[0].status==="sending")return {status:"duplicate"};
   if(Number(rows[0].attempts||0)>=5)return {status:"failed",error:"retry limit reached"};
   id=rows[0].id;
   const update=await fetch(base+"/rest/v1/telegram_notification_events?id=eq."+encodeURIComponent(id),{
    method:"PATCH",headers:{...headers,Prefer:"return=minimal"},
    body:JSON.stringify({status:"sending",attempts:Number(rows[0].attempts||0)+1,locked_at:new Date().toISOString(),error_message:null,message:input.message.slice(0,4000)}),cache:"no-store"
   });
   if(!update.ok)throw new Error("notification claim HTTP "+update.status);
  }else{
   const insert=await fetch(base+"/rest/v1/telegram_notification_events",{method:"POST",headers:{...headers,Prefer:"return=representation"},
    body:JSON.stringify([{engine_id:input.engineId,event_type:input.eventType,event_key:input.eventKey,message:input.message.slice(0,4000),status:"sending",attempts:1,locked_at:new Date().toISOString()}]),cache:"no-store"});
   if(!insert.ok)throw new Error("notification insert HTTP "+insert.status);
   const created=await insert.json();id=created?.[0]?.id;
   if(!id)return {status:"duplicate"};
  }
  return deliver(id,input.message);
 }catch(error){return {status:"failed",error:String(error).slice(0,180)};}
}
