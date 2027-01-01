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
 const storage=async(path:string,method:"POST"|"DELETE",body?:BodyInit,contentType="application/json")=>{
  const response=await fetch(base+"/storage/v1/object/trading-backups/"+path,{method,headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":contentType,...(method==="POST"?{"x-upsert":"true"}:{})},body,cache:"no-store"});
  const text=await response.text();
  if(!response.ok&&response.status!==404)throw new Error("Storage "+method+" "+response.status+": "+text.slice(0,200));
  return response.status;
 };
 const now=new Date(),backupId=crypto.randomUUID(),sidecarPath="manifests/"+backupId+".json",latestPath="manifests/latest.json";
 const tables:Record<string,any[]>={},rowCounts:Record<string,number>={};let uploadedPath="",sidecarUploaded=false;
 try{
  for(const spec of BACKUP_TABLES){
   const tableCutoff=new Date(now.getTime()-(spec.days??180)*24*60*60*1000).toISOString();
   const rows=await fetchTablePages(base,key,spec.name,spec.order,spec.filter||null,tableCutoff);
   tables[spec.name]=rows;rowCounts[spec.name]=rows.length;
  }
  const payload={format:BACKUP_FORMAT,created_at:now.toISOString(),retention_days:30,
   note:"Application-state backup: engines, strategies, model versions, confirmed signals, virtual portfolios/positions, 30 days of minute-level equity snapshots, currency audit events, paper trades, one year of research events/observations, incidents and notification history. Supabase schema, Auth users and Edge secrets require native Supabase backups.",
   tables};
  const raw=new TextEncoder().encode(JSON.stringify(payload)),compressed=await gzip(raw),checksum=await sha256Hex(raw);
  const objectPath="daily/"+now.toISOString().replace(/[:.]/g,"-")+"-"+backupId+".json.gz";uploadedPath=objectPath;
  await storage(objectPath,"POST",toArrayBuffer(compressed),"application/gzip");
  const retentionUntil=new Date(now.getTime()+30*24*60*60*1000).toISOString();
  const sidecar={format:BACKUP_FORMAT,backup_id:backupId,object_path:objectPath,sha256:checksum,compressed_bytes:compressed.byteLength,row_counts:rowCounts,created_at:now.toISOString(),retention_until:retentionUntil,status:"completed"};
  const sidecarBytes=new TextEncoder().encode(JSON.stringify(sidecar));
  await storage(sidecarPath,"POST",sidecarBytes);
  sidecarUploaded=true;
  // Keep an independent latest pointer so recovery remains possible if the manifest table is lost.
  await storage(latestPath,"POST",sidecarBytes);
  const manifest=(await rest("trading_backup_manifests",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify([{
   id:backupId,object_path:objectPath,sha256:checksum,compressed_bytes:compressed.byteLength,row_counts:rowCounts,status:"completed",
   created_at:now.toISOString(),retention_until:retentionUntil
  }])}))[0];
  const expired=await rest("trading_backup_manifests?select=id,object_path&retention_until=lt."+encodeURIComponent(now.toISOString())+"&limit=100") as {id:string;object_path:string}[];
  let deleted=0;
  for(const item of expired){
   const remove=await storage(item.object_path,"DELETE");
   if(remove===404||remove===200||remove===204){
    const sidecarRemove=await storage("manifests/"+item.id+".json","DELETE");
    if(sidecarRemove===404||sidecarRemove===200||sidecarRemove===204){await rest("trading_backup_manifests?id=eq."+item.id,{method:"DELETE"});deleted++;}
   }
  }
  const remaining=await rest("trading_backup_manifests?select=id,object_path,sha256,compressed_bytes,row_counts,created_at,retention_until&status=eq.completed&retention_until=gt."+encodeURIComponent(now.toISOString())+"&order=created_at.desc&limit=1") as any[];
  if(remaining.length){
   const latest=remaining[0],pointer={format:BACKUP_FORMAT,backup_id:latest.id,object_path:latest.object_path,sha256:latest.sha256,compressed_bytes:Number(latest.compressed_bytes),row_counts:latest.row_counts,created_at:latest.created_at,retention_until:latest.retention_until,status:"completed"};
   await storage(latestPath,"POST",new TextEncoder().encode(JSON.stringify(pointer)));
  }else await storage(latestPath,"DELETE");
  return Response.json({status:"completed",backup_id:manifest.id,created_at:now.toISOString(),compressed_bytes:compressed.byteLength,
   sha256:checksum,row_counts:rowCounts,expired_backups_deleted:deleted,retention_days:30,sidecar_manifest:true,latest_pointer:true});
 }catch(error){
  const message=String(error).slice(0,400);
  // Preserve a complete object+sidecar pair if the database manifest insert failed.
  if(uploadedPath&&!sidecarUploaded){try{await storage(uploadedPath,"DELETE");}catch{}}
  try{
   await rest("trading_backup_manifests",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify([{
    object_path:"failed/"+new Date().toISOString().replace(/[:.]/g,"-")+"-"+crypto.randomUUID()+".json.gz",
    sha256:await sha256Hex(new TextEncoder().encode(message)),compressed_bytes:0,row_counts:rowCounts,status:"failed",
    error_message:message,retention_until:new Date(Date.now()+30*24*60*60*1000).toISOString()
   }])});
  }catch{}
  return Response.json({status:"failed",error:message,partial_row_counts:rowCounts,backup_id:sidecarUploaded?backupId:null,sidecar_preserved:sidecarUploaded},{status:500});
 }
});
