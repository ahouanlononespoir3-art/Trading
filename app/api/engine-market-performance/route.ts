import { NextResponse } from "next/server";
import { cookies } from "next/headers";
const cookieNames=["trading_access_token","trading_refresh_token","trading_access_expires_at"] as const;
export async function GET(){
 try{
  const jar=await cookies();let access=jar.get(cookieNames[0])?.value;
  const refresh=jar.get(cookieNames[1])?.value;const expires=Number(jar.get(cookieNames[2])?.value||0);
  if(!access||!refresh)return NextResponse.json({error:"Authentification propriétaire requise."},{status:401});
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if(!url||!key)return NextResponse.json({error:"Service non configuré."},{status:503});
  if(expires<Date.now()+60_000){
   const refreshed=await fetch(url+"/auth/v1/token?grant_type=refresh_token",{method:"POST",headers:{apikey:key,"Content-Type":"application/json"},body:JSON.stringify({refresh_token:refresh}),cache:"no-store"});
   if(!refreshed.ok){for(const name of cookieNames)jar.delete(name);return NextResponse.json({error:"Session expirée."},{status:401});}
   const session=await refreshed.json();access=session.access_token;
   const options={httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax" as const,path:"/",priority:"high" as const};
   jar.set(cookieNames[0],session.access_token,{...options,maxAge:Math.max(60,Number(session.expires_in||3600))});
   jar.set(cookieNames[1],session.refresh_token,{...options,maxAge:60*60*24*30});
   jar.set(cookieNames[2],String(Date.now()+Number(session.expires_in||3600)*1000),{...options,maxAge:Math.max(60,Number(session.expires_in||3600))});
  }
  const response=await fetch(url+"/rest/v1/rpc/get_public_engine_market_performance",{method:"POST",headers:{apikey:key,Authorization:"Bearer "+access,"Content-Type":"application/json"},body:"{}",cache:"no-store"});
  if(!response.ok)return NextResponse.json({error:"Statistiques privées indisponibles."},{status:response.status===401||response.status===403?403:502});
  return NextResponse.json(await response.json(),{headers:{"Cache-Control":"private, no-store"}});
 }catch{return NextResponse.json({error:"Lecture des performances impossible."},{status:502});}
}
