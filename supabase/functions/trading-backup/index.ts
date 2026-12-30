import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { BACKUP_FORMAT,BACKUP_TABLES,fetchTablePages,gzip,sha256Hex,toArrayBuffer } from "../_shared/backup.ts";
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return Response.json({error:"POST requis"},{status:405});
 const base=Deno.env.get("SUPABASE_URL")||"",key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!base||!key)return Response.json({error:"Configuration Supabase absente"},{status:500});
 const headers={apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"};
 const auth=await fetch(base+"/rest/v1/rpc/verify_deriv_worker_secret",{method:"POST",headers,body:JSON.stringify({candidate:req.headers.get("x-worker-secret")||""})});
 if(!auth.ok||await auth.json()!==true)return Response.json({error:"Non autorisé"},{status:401});
 const rest=async(path:string,init:RequestInit={})=>{
  const response=await fetch(base+"/rest/v1/"+path,{...init,headers:{...headers,...(init.headers||{})},cache:"no-store"});
  const body=await response.text();if(!response.ok)throw new Error("REST "+response.status+": "+body.slice(0,220));return body?JSON.parse(body):null;
 };
 const now=new Date();
 const tables:Record<string,any[]>={},rowCounts:Record<string,number>={};let uploadedPath="";
 try{
  for(const spec of BACKUP_TABLES){
   const tableCutoff=new Date(now.getTime()-(spec.days??180)*24*60*60*1000).toISOString();
   const rows=await fetchTablePages(base,key,spec.name,spec.order,spec.filter||null,tableCutoff);
   tables[spec.name]=rows;rowCounts[spec.name]=rows.length;
  }
  const payload={format:BACKUP_FORMAT,created_at:now.toISOString(),retention_days:30,
   note:"Application-state backup: engines, strategies, confirmed signals, virtual portfolios/positions, recent equity snapshots, currency audit events, paper trades, incidents and notification history. Raw candidate/observation research and OHLC candles are re-collected; Supabase schema, Auth users and Edge secrets require native Supabase backups.",
   tables};
  const raw=new TextEncoder().encode(JSON.stringify(payload)),compressed=await gzip(raw),checksum=await sha256Hex(raw);
  const objectPath="daily/"+now.toISOString().replace(/[:.]/g,"-")+"-"+crypto.randomUUID()+".json.gz";uploadedPath=objectPath;
  const upload=await fetch(base+"/storage/v1/object/trading-backups/"+objectPath,{method:"POST",
   headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/gzip","x-upsert":"true"},body:toArrayBuffer(compressed)});
  const uploadBody=await upload.text();if(!upload.ok)throw new Error("Storage upload "+upload.status+": "+uploadBody.slice(0,200));
  const manifest=(await rest("trading_backup_manifests",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify([{
   object_path:objectPath,sha256:checksum,compressed_bytes:compressed.byteLength,row_counts:rowCounts,status:"completed",
   retention_until:new Date(now.getTime()+30*24*60*60*1000).toISOString()
  }])}))[0];
  const expired=await rest("trading_backup_manifests?select=id,object_path&retention_until=lt."+encodeURIComponent(now.toISOString())+"&limit=100") as {id:string;object_path:string}[];
  let deleted=0;
  for(const item of expired){
   const remove=await fetch(base+"/storage/v1/object/trading-backups/"+item.object_path,{method:"DELETE",headers:{apikey:key,Authorization:"Bearer "+key}});
   if(remove.ok||remove.status===404){await rest("trading_backup_manifests?id=eq."+item.id,{method:"DELETE"});deleted++;}
  }
  return Response.json({status:"completed",backup_id:manifest.id,created_at:now.toISOString(),compressed_bytes:compressed.byteLength,
   sha256:checksum,row_counts:rowCounts,expired_backups_deleted:deleted,retention_days:30});
 }catch(error){
  const message=String(error).slice(0,400);
  if(uploadedPath){try{await fetch(base+"/storage/v1/object/trading-backups/"+uploadedPath,{method:"DELETE",headers:{apikey:key,Authorization:"Bearer "+key}});}catch{}}
  try{
   await rest("trading_backup_manifests",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify([{
    object_path:"failed/"+new Date().toISOString().replace(/[:.]/g,"-")+"-"+crypto.randomUUID()+".json.gz",
    sha256:await sha256Hex(new TextEncoder().encode(message)),compressed_bytes:0,row_counts:rowCounts,status:"failed",
    error_message:message,retention_until:new Date(Date.now()+30*24*60*60*1000).toISOString()
   }])});
  }catch{}
  return Response.json({status:"failed",error:message,partial_row_counts:rowCounts}, {status:500});
 }
});
