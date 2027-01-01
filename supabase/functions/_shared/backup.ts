export const BACKUP_FORMAT="trading-application-backup-v1";
export type BackupTableSpec={name:string;conflict:string;order:string;filter?:string;days?:number;optional?:boolean};
export const BACKUP_TABLES:BackupTableSpec[]=[
 {name:"autonomous_engine_state",conflict:"engine_id",order:"engine_id.asc"},
 {name:"virtual_portfolios",conflict:"engine_id",order:"engine_id.asc"},
 {name:"virtual_portfolio_equity_snapshots",conflict:"engine_id,captured_minute",order:"captured_minute.asc,engine_id.asc",filter:"captured_minute=gte.",days:30},
 {name:"virtual_portfolio_currency_events",conflict:"engine_id,converted_at",order:"converted_at.asc,engine_id.asc"},
 {name:"autonomous_strategies",conflict:"id",order:"id.asc"},
 {name:"autonomous_model_versions",conflict:"id",order:"engine_id.asc,model_key.asc,version.asc",optional:true},
 {name:"engine_confirmed_signals",conflict:"engine_id,signal_key",order:"confirmed_at.asc,engine_id.asc,signal_key.asc"},
 {name:"autonomous_research_runs",conflict:"id",order:"id.asc",filter:"started_at=gte."},
 {name:"autonomous_research_events",conflict:"id",order:"created_at.asc,id.asc",filter:"created_at=gte.",days:365,optional:true},
 {name:"autonomous_strategy_observations",conflict:"id",order:"created_at.asc,id.asc",filter:"created_at=gte.",days:365,optional:true},
 {name:"deriv_scan_runs",conflict:"id",order:"id.asc",filter:"started_at=gte."},
 {name:"virtual_positions",conflict:"engine_id,signal_id",order:"opened_at.asc,engine_id.asc,signal_id.asc"},
 {name:"autonomous_strategy_paper_trades",conflict:"id",order:"id.asc"},
 {name:"autonomous_strategy_variant_runs",conflict:"id",order:"id.asc",filter:"created_at=gte."},
 {name:"autonomous_engine_incidents",conflict:"id",order:"id.asc"},
 {name:"telegram_notification_events",conflict:"id",order:"id.asc",filter:"created_at=gte.",days:90}
];
export const RESTORE_ORDER=[
 "autonomous_engine_state","virtual_portfolios","virtual_portfolio_equity_snapshots","virtual_portfolio_currency_events","autonomous_strategies","autonomous_model_versions","engine_confirmed_signals",
 "autonomous_research_runs","deriv_scan_runs","autonomous_research_events","autonomous_strategy_observations","virtual_positions","autonomous_strategy_paper_trades","autonomous_strategy_variant_runs","autonomous_engine_incidents","telegram_notification_events"
];
export function toArrayBuffer(bytes:Uint8Array):ArrayBuffer{
 const copy=new Uint8Array(bytes.byteLength);
 copy.set(bytes);
 return copy.buffer;
}
export async function sha256Hex(bytes:Uint8Array):Promise<string>{
 const digest=await crypto.subtle.digest("SHA-256",toArrayBuffer(bytes));
 return [...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,"0")).join("");
}
export async function gzip(bytes:Uint8Array):Promise<Uint8Array>{
 const stream=new Blob([toArrayBuffer(bytes)]).stream().pipeThrough(new CompressionStream("gzip"));
 return new Uint8Array(await new Response(stream).arrayBuffer());
}
export async function gunzip(bytes:Uint8Array):Promise<Uint8Array>{
 const stream=new Blob([toArrayBuffer(bytes)]).stream().pipeThrough(new DecompressionStream("gzip"));
 return new Uint8Array(await new Response(stream).arrayBuffer());
}
export async function fetchTablePages(base:string,key:string,table:string,order:string,filter:string|null,cutoff:string):Promise<any[]>{
 const rows:any[]=[],headers={apikey:key,Authorization:"Bearer "+key};
 let complete=false;
 for(let offset=0;offset<=100000;offset+=1000){
  const query="select=*&order="+encodeURIComponent(order)+(filter?"&"+filter+encodeURIComponent(cutoff):"");
  const response=await fetch(base+"/rest/v1/"+table+"?"+query,{headers:{...headers,Range:offset+"-"+(offset+999)},cache:"no-store"});
  const body=await response.text();
  if(!response.ok)throw new Error(table+" HTTP "+response.status+": "+body.slice(0,180));
  const page=body?JSON.parse(body):[];
  if(!Array.isArray(page))throw new Error(table+" returned a non-array response");
  rows.push(...page);
  if(page.length<1000){complete=true;break;}
 }
 if(!complete)throw new Error(table+" exceeds the 100,000-row backup safety limit");
 return rows;
}
export async function upsertTablePages(base:string,key:string,table:string,conflict:string,rows:any[]):Promise<number>{
 const headers={apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"};
 let restored=0;
 for(let i=0;i<rows.length;i+=500){
  const response=await fetch(base+"/rest/v1/"+table+"?on_conflict="+encodeURIComponent(conflict),{
   method:"POST",headers:{...headers,Prefer:"resolution=merge-duplicates,return=minimal"},
   body:JSON.stringify(rows.slice(i,i+500)),cache:"no-store"
  });
  const body=await response.text();
  if(!response.ok)throw new Error(table+" restore HTTP "+response.status+": "+body.slice(0,180));
  restored+=Math.min(500,rows.length-i);
 }
 return restored;
}
export function isValidBackup(value:any):boolean{
 return !!value&&value.format===BACKUP_FORMAT&&typeof value.created_at==="string"&&Number.isFinite(Date.parse(value.created_at))&&
  !!value.tables&&typeof value.tables==="object"&&!Array.isArray(value.tables)&&
  Object.keys(value.tables).every(name=>BACKUP_TABLES.some(t=>t.name===name))&&
  Object.values(value.tables).every(rows=>Array.isArray(rows));
}

export function isValidBackupManifest(value:any):boolean{
 return !!value&&value.format===BACKUP_FORMAT&&typeof value.backup_id==="string"&&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.backup_id)&&
  typeof value.object_path==="string"&&/^daily\/[A-Za-z0-9._-]+\.json\.gz$/.test(value.object_path)&&
  typeof value.sha256==="string"&&/^[0-9a-f]{64}$/i.test(value.sha256)&&
  Number.isSafeInteger(value.compressed_bytes)&&value.compressed_bytes>0&&
  !!value.row_counts&&typeof value.row_counts==="object"&&!Array.isArray(value.row_counts)&&
  typeof value.created_at==="string"&&Number.isFinite(Date.parse(value.created_at))&&
  Date.parse(value.created_at)<=Date.now()+5*60_000&&
  typeof value.retention_until==="string"&&Number.isFinite(Date.parse(value.retention_until))&&
  Date.parse(value.retention_until)>Date.now()&&Date.parse(value.retention_until)>Date.parse(value.created_at)&&
  value.status==="completed";
}
