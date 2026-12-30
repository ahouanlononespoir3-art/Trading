import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { BACKUP_TABLES,BACKUP_FORMAT,RESTORE_ORDER,gunzip,sha256Hex,isValidBackup,isValidBackupManifest,upsertTablePages } from "../_shared/backup.ts";
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return Response.json({error:"POST requis"},{status:405});
 const base=Deno.env.get("SUPABASE_URL")||"",key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"",restoreSecret=Deno.env.get("TRADING_RESTORE_CONFIRMATION_SECRET")||"";
 if(!base||!key)return Response.json({error:"Configuration Supabase absente"},{status:500});
 if(!restoreSecret)return Response.json({error:"TRADING_RESTORE_CONFIRMATION_SECRET non configuré"},{status:503});
 if(req.headers.get("x-restore-secret")!==restoreSecret)return Response.json({error:"Non autorisé"},{status:401});
 const headers={apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"};
 const rest=async(path:string,init:RequestInit={})=>{
  const response=await fetch(base+"/rest/v1/"+path,{...init,headers:{...headers,...(init.headers||{})},cache:"no-store"});
  const body=await response.text();if(!response.ok)throw new Error("REST "+response.status+": "+body.slice(0,220));return body?JSON.parse(body):null;
 };
 let backupId="",mode="dry_run",counts:Record<string,number>={},errors:string[]=[],manifestInDb=false;
 try{
  const body=await req.json();backupId=String(body.backup_id||"");mode=String(body.mode||"dry_run");
  if(!backupId||!["dry_run","restore"].includes(mode)|| (backupId!=="latest"&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(backupId)))return Response.json({error:"backup_id UUID|latest et mode dry_run|restore requis"},{status:400});
  let manifest:any=null;
  if(backupId==="latest"){
   const sidecar=await fetch(base+"/storage/v1/object/authenticated/trading-backups/manifests/latest.json",{headers:{apikey:key,Authorization:"Bearer "+key},cache:"no-store"});
   if(sidecar.ok)manifest=await sidecar.json();
  }else{
   const manifests=await rest("trading_backup_manifests?id=eq."+encodeURIComponent(backupId)+"&select=id,object_path,sha256,status,compressed_bytes,row_counts,created_at,retention_until&limit=1") as any[];
   if(manifests[0]){manifest={...manifests[0],backup_id:manifests[0].id,format:BACKUP_FORMAT};manifestInDb=true;}
   else{
    const sidecar=await fetch(base+"/storage/v1/object/authenticated/trading-backups/manifests/"+backupId+".json",{headers:{apikey:key,Authorization:"Bearer "+key},cache:"no-store"});
    if(sidecar.ok)manifest=await sidecar.json();
   }
  }
  if(!isValidBackupManifest(manifest))return Response.json({error:"Sauvegarde introuvable, expirée ou manifeste invalide"},{status:404});
  backupId=manifest.backup_id;
  const download=await fetch(base+"/storage/v1/object/authenticated/trading-backups/"+manifest.object_path,{headers:{apikey:key,Authorization:"Bearer "+key},cache:"no-store"});
  if(!download.ok)throw new Error("Storage download HTTP "+download.status);
  const compressed=new Uint8Array(await download.arrayBuffer());
  if(compressed.byteLength!==Number(manifest.compressed_bytes))throw new Error("Taille compressée différente du manifeste");
  const raw=await gunzip(compressed),checksum=await sha256Hex(raw);
  if(checksum!==manifest.sha256)throw new Error("SHA-256 invalide : restauration refusée");
  const payload=JSON.parse(new TextDecoder().decode(raw));
  if(!isValidBackup(payload)||payload.format!==BACKUP_FORMAT)throw new Error("Format de sauvegarde non reconnu");
  for(const spec of BACKUP_TABLES){
   if(payload.tables[spec.name]===undefined&&spec.optional){counts[spec.name]=0;continue;}
   if(!Array.isArray(payload.tables[spec.name]))throw new Error("Table absente de la sauvegarde : "+spec.name);
   counts[spec.name]=payload.tables[spec.name].length;
  }
  if(mode==="dry_run"){
   await rest("trading_backup_restore_events",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify([{backup_id:manifestInDb?backupId:null,status:"dry_run",row_counts:counts,errors:[]}])});
   return Response.json({status:"dry_run",backup_id:backupId,created_at:payload.created_at,row_counts:counts,
    note:"Aucune donnée modifiée. Le mode restore fusionne les lignes par clé primaire sans supprimer les lignes plus récentes."});
  }
  const restored:Record<string,number>={};
  try{
   for(const table of RESTORE_ORDER){
    const spec=BACKUP_TABLES.find(x=>x.name===table)!;
    const rows=payload.tables[table]||[];
    let safeRows=(table==="virtual_portfolio_equity_snapshots"||table==="virtual_portfolio_currency_events")
     ?rows.map(({id,...row}:any)=>row):rows;
    if(table==="engine_confirmed_signals"){
     safeRows=rows.map(({portfolio_position_id,...row}:any)=>({...row,portfolio_position_id:null}));
    }
    if(table==="autonomous_engine_incidents"){
     const eligible:any[]=[];
     for(const incident of safeRows){
      if(incident.status==="open"){
       const existing=await rest("autonomous_engine_incidents?engine_id=eq."+encodeURIComponent(String(incident.engine_id))+"&code=eq."+encodeURIComponent(String(incident.code))+"&status=eq.open&select=id&limit=1");
       if(Array.isArray(existing)&&existing.length)continue;
      }
      eligible.push(incident);
     }
     safeRows=eligible;
    }
    restored[table]=await upsertTablePages(base,key,table,spec.conflict,safeRows);
   }
   await rest("rpc/sync_trading_restore_sequences",{method:"POST",body:JSON.stringify({})});
   for(const signal of (payload.tables.engine_confirmed_signals||[])){
    if(!signal.portfolio_position_id)continue;
    const positions=await rest("virtual_positions?engine_id=eq."+encodeURIComponent(String(signal.engine_id))+"&signal_id=eq."+encodeURIComponent(String(signal.signal_key))+"&select=id&limit=1") as any[];
    if(!positions.length){errors.push("Position virtuelle absente pour le signal "+String(signal.signal_key));continue;}
    await rest("engine_confirmed_signals?engine_id=eq."+encodeURIComponent(String(signal.engine_id))+"&signal_key=eq."+encodeURIComponent(String(signal.signal_key)),{
     method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({portfolio_position_id:positions[0].id})
    });
   }
  }catch(error){errors.push(String(error).slice(0,500));}
  const status=errors.length?"failed":"completed";
  await rest("trading_backup_restore_events",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify([{backup_id:manifestInDb?backupId:null,status,row_counts:restored,errors}])});
  if(errors.length)return Response.json({status:"failed",backup_id:backupId,restored_rows:restored,errors,
   note:"Restauration fusionnée partielle ; relancer après correction est idempotent."},{status:500});
  return Response.json({status:"completed",backup_id:backupId,restored_rows:restored,
   note:"Restauration fusionnée terminée. Les lignes absentes du backup ne sont pas supprimées."});
 }catch(error){
  errors.push(String(error).slice(0,500));
  if(backupId){
   try{await rest("trading_backup_restore_events",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify([{backup_id:manifestInDb?backupId:null,status:"failed",row_counts:counts,errors}])});}catch{}
  }
  return Response.json({status:"failed",error:String(error).slice(0,500)},{status:500});
 }
});
