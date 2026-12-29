import "jsr:@supabase/functions-js/edge-runtime.d.ts";

type Candidate={id:number;symbol:string;market_name:string;timeframe:string;strategy?:string;strategy_key?:string;direction:string;created_at:string;candle_at:string;rationale?:unknown};
const ENGINE_SOURCES=[{engine:"DERIV",table:"deriv_strategy_candidates",keyField:"strategy"},{engine:"QUANT_1",table:"quant1_research_candidates",keyField:"strategy_key"}] as const;
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return Response.json({error:"POST requis"},{status:405});
 const base=Deno.env.get("SUPABASE_URL")||"",key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!base||!key)return Response.json({error:"Configuration absente"},{status:500});
 const headers={apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"};
 const auth=await fetch(base+"/rest/v1/rpc/verify_deriv_worker_secret",{method:"POST",headers,body:JSON.stringify({candidate:req.headers.get("x-worker-secret")||""})});
 if(!auth.ok||await auth.json()!==true)return Response.json({error:"Non autorise"},{status:401});
 const rest=async(path:string,init:RequestInit={})=>{const response=await fetch(base+"/rest/v1/"+path,{...init,headers:{...headers,...(init.headers||{})}});const body=await response.text();if(!response.ok)throw new Error("DB "+response.status+" "+body.slice(0,250));return body?JSON.parse(body):null;};
 const results:any[]=[];
 for(const source of ENGINE_SOURCES){
  const select="id,symbol,market_name,timeframe,"+source.keyField+",direction,created_at,candle_at,rationale";
  const rows=await rest(source.table+"?select="+select+"&order=created_at.desc&limit=1000") as Candidate[];
  const groups=new Map<string,Candidate[]>();
  for(const row of rows){const raw=String((row as any)[source.keyField]||"").trim();if(!raw)continue;const list=groups.get(raw)||[];list.push(row);groups.set(raw,list);}
  let created=0,existing=0;
  for(const [raw,candidates] of groups){
   const strategyKey=raw.toLowerCase().replace(/[^a-z0-9_]+/g,"_").slice(0,100);
   const found=await rest("autonomous_strategies?engine_id=eq."+source.engine+"&strategy_key=eq."+encodeURIComponent(strategyKey)+"&select=id,version,status&limit=1");
   const symbols=[...new Set(candidates.map(x=>x.symbol))],frames=[...new Set(candidates.map(x=>x.timeframe))];
   const summary={source_table:source.table,candidate_count:candidates.length,markets_seen:symbols.length,timeframes:frames,latest_candidate_at:candidates[0]?.created_at||null,source_candidate_ids:candidates.slice(0,100).map(x=>x.id),evidence_state:"DISCOVERY_ONLY",promotion_blockers:["Aucun résultat de backtest hors échantillon associé","Aucune preuve paper trading persistée","Aucun test de stress indépendant","Aucune validation walk-forward agrégée"]};
   if(Array.isArray(found)&&found.length){existing++;continue;}
   const inserted=await rest("autonomous_strategies",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify([{engine_id:source.engine,strategy_key:strategyKey,version:1,family:raw,parameters:{source_table:source.table,observed_timeframes:frames,observed_markets:symbols},status:"discovered",discovery_metrics:{candidate_count:candidates.length,markets_seen:symbols.length},rejection_reasons:[],approval_evidence:summary}])});
   const strategyId=inserted?.[0]?.id;
   if(strategyId){created++;await rest("autonomous_research_events",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify([{engine_id:source.engine,strategy_id:strategyId,event_type:"strategy_discovered",payload:summary}])});}
  }
  results.push({engine:source.engine,candidates:rows.length,strategy_families:groups.size,created,existing});
 }
 return Response.json({status:"completed",results,promotion_enabled:false,live_orders:false,note:"Découverte persistée uniquement. Aucune stratégie n'est activée sans preuves indépendantes complètes."});
});
