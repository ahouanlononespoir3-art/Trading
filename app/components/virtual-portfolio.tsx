"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import "./virtual-portfolio.css";

type EngineId = "DERIV" | "QUANT_1";
type Currency = "XOF" | "EUR" | "USD";
type AuthSession = { access_token:string; refresh_token:string; expires_at:number; email:string };
type Portfolio = { engine_id:EngineId; initial_capital:string|number; currency:Currency; realized_pnl:string|number; updated_at:string };
type Position = { id:string; signal_id:string; symbol:string; side:"BUY"|"SELL"; entry:string|number; stop_loss:string|number; take_profit:string|number; current_price:string|number; quantity:string|number; risk_budget:string|number; risk_percent:string|number; floating_pnl:string|number; realized_pnl:string|number|null; status:"OPEN"|"CLOSED_TP"|"CLOSED_SL"|"CLOSED_OTHER"; opened_at:string; closed_at:string|null; close_price:string|number|null; close_reason:string|null; risk_metadata:Record<string,unknown> };
type Props = { engineId:EngineId; view:"active"|"history" };

const STORAGE_KEY="di_virtual_portfolio_auth_v1";
const OWNER_EMAIL="ahouanlononespoir3@gmail.com";
const fmt=(value:number,currency:Currency)=>new Intl.NumberFormat("fr-FR",{style:"currency",currency,maximumFractionDigits:currency==="XOF"?0:2}).format(Number.isFinite(value)?value:0);
const n=(value:string|number|null|undefined)=>value===null||value===undefined?0:Number(value);
const statusLabel=(status:Position["status"])=>status==="CLOSED_TP"?"TAKE PROFIT":status==="CLOSED_SL"?"STOP LOSS":"CLÔTURÉ";

export default function VirtualPortfolio({engineId,view}:Props){
  const [session,setSession]=useState<AuthSession|null>(null);
  const [authReady,setAuthReady]=useState(false);
  const [email,setEmail]=useState(OWNER_EMAIL);
  const [otp,setOtp]=useState("");
  const [otpSent,setOtpSent]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [portfolio,setPortfolio]=useState<Portfolio|null>(null);
  const [positions,setPositions]=useState<Position[]>([]);
  const [loading,setLoading]=useState(false);
  const [capitalDraft,setCapitalDraft]=useState("");
  const [currencyDraft,setCurrencyDraft]=useState<Currency>("USD");
  const [capitalBusy,setCapitalBusy]=useState(false);
  const [lastRefresh,setLastRefresh]=useState<string|null>(null);

  const baseUrl=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  const saveSession=useCallback((next:AuthSession|null)=>{
    setSession(next);
    if(typeof window!=="undefined"){
      if(next)window.sessionStorage.setItem(STORAGE_KEY,JSON.stringify(next));
      else window.sessionStorage.removeItem(STORAGE_KEY);
    }
  },[]);

  const refreshToken=useCallback(async(current:AuthSession)=>{
    if(!baseUrl||!publishableKey)throw new Error("Configuration Supabase absente.");
    const response=await fetch(baseUrl+"/auth/v1/token?grant_type=refresh_token",{method:"POST",headers:{apikey:publishableKey,"Content-Type":"application/json"},body:JSON.stringify({refresh_token:current.refresh_token}),cache:"no-store"});
    const body=await response.json();
    if(!response.ok)throw new Error(body.msg||body.message||"Session expirée. Reconnecte-toi.");
    const next:AuthSession={access_token:body.access_token,refresh_token:body.refresh_token,expires_at:Math.floor(Date.now()/1000)+(body.expires_in||3600),email:body.user?.email||current.email};
    saveSession(next);
    return next;
  },[baseUrl,publishableKey,saveSession]);

  useEffect(()=>{
    let cancelled=false;
    const restore=async()=>{
      try{
        const hash=new URLSearchParams(window.location.hash.replace(/^#/,""));
        const access=hash.get("access_token"),refresh=hash.get("refresh_token");
        if(access&&refresh&&baseUrl&&publishableKey){
          const response=await fetch(baseUrl+"/auth/v1/user",{headers:{apikey:publishableKey,Authorization:"Bearer "+access},cache:"no-store"});
          const user=response.ok?await response.json():null;
          if(!cancelled){
            saveSession({access_token:access,refresh_token:refresh,expires_at:Math.floor(Date.now()/1000)+Number(hash.get("expires_in")||3600),email:user?.email||""});
            window.history.replaceState(null,"",window.location.pathname+window.location.search);
          }
          return;
        }
        const raw=window.sessionStorage.getItem(STORAGE_KEY);
        if(raw){const parsed=JSON.parse(raw) as AuthSession;if(parsed.access_token&&parsed.refresh_token&&parsed.expires_at&&!cancelled)saveSession(parsed);}
      }catch{window.sessionStorage.removeItem(STORAGE_KEY);}
      finally{if(!cancelled)setAuthReady(true);}
    };
    void restore();
    return()=>{cancelled=true;};
  },[baseUrl,publishableKey,saveSession]);

  useEffect(()=>{
    if(!session)return;
    const delay=Math.max(1000,(session.expires_at-Math.floor(Date.now()/1000)-60)*1000);
    const timer=window.setTimeout(()=>{void refreshToken(session).catch(()=>{saveSession(null);setNotice("Session expirée. Reconnecte-toi pour accéder au portefeuille.");});},delay);
    return()=>window.clearTimeout(timer);
  },[session,refreshToken,saveSession]);

  const requestOtp=async()=>{
    if(!baseUrl||!publishableKey){setNotice("Configuration Supabase publique manquante sur le déploiement.");return;}
    const normalized=email.trim().toLowerCase();
    if(normalized!==OWNER_EMAIL){setNotice("Cette connexion est réservée au propriétaire autorisé.");return;}
    setBusy(true);setNotice("");
    try{
      const response=await fetch(baseUrl+"/auth/v1/otp?redirect_to="+encodeURIComponent(window.location.origin+"/"),{method:"POST",headers:{apikey:publishableKey,"Content-Type":"application/json"},body:JSON.stringify({email:normalized,create_user:true}),cache:"no-store"});
      const body=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(body.msg||body.message||"Impossible de créer la session propriétaire. Réessaie plus tard.");
      setEmail(normalized);setOtpSent(true);setNotice("E-mail de vérification envoyé. Ouvre le lien reçu ou saisis le code à 6 chiffres. Le compte propriétaire et ses deux accès seront attribués automatiquement après vérification.");
    }catch(error){setNotice(error instanceof Error?error.message:"Erreur d'authentification");}
    finally{setBusy(false);}
  };

  const verifyOtp=async()=>{
    if(!baseUrl||!publishableKey)return;
    const token=otp.replace(/\s/g,"");
    if(!/^\d{6}$/.test(token)){setNotice("Saisis le code à 6 chiffres reçu par e-mail.");return;}
    setBusy(true);setNotice("");
    try{
      const response=await fetch(baseUrl+"/auth/v1/verify",{method:"POST",headers:{apikey:publishableKey,"Content-Type":"application/json"},body:JSON.stringify({email:email.trim().toLowerCase(),token,type:"email"}),cache:"no-store"});
      const body=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(body.msg||body.message||"Code invalide ou expiré.");
      if(!body.access_token||!body.refresh_token)throw new Error("La réponse Auth ne contient pas de session valide.");
      saveSession({access_token:body.access_token,refresh_token:body.refresh_token,expires_at:Math.floor(Date.now()/1000)+(body.expires_in||3600),email:body.user?.email||email.trim().toLowerCase()});
      setNotice("Connexion réussie.");setOtp("");setOtpSent(false);
    }catch(error){setNotice(error instanceof Error?error.message:"Erreur de vérification");}
    finally{setBusy(false);}
  };

  const signOut=async()=>{
    if(session&&baseUrl&&publishableKey){try{await fetch(baseUrl+"/auth/v1/logout",{method:"POST",headers:{apikey:publishableKey,Authorization:"Bearer "+session.access_token},cache:"no-store"});}catch{}}
    saveSession(null);setPortfolio(null);setPositions([]);setNotice("Session fermée.");
  };

  const loadPortfolio=useCallback(async()=>{
    if(!session||!baseUrl||!publishableKey)return;
    setLoading(true);
    try{
      const headers={apikey:publishableKey,Authorization:"Bearer "+session.access_token};
      const query="?select=engine_id,initial_capital,currency,realized_pnl,updated_at&engine_id=eq."+engineId;
      const [portfolioResponse,positionsResponse]=await Promise.all([
        fetch(baseUrl+"/rest/v1/virtual_portfolios"+query,{headers,cache:"no-store"}),
        fetch(baseUrl+"/rest/v1/virtual_positions?select=*&engine_id=eq."+engineId+"&order=opened_at.desc",{headers:{apikey:publishableKey,Authorization:"Bearer "+session.access_token,Prefer:"count=exact","Range":"0-4999"},cache:"no-store"})
      ]);
      if(portfolioResponse.status===401||positionsResponse.status===401)throw new Error("Session expirée. Reconnecte-toi.");
      if(!portfolioResponse.ok||!positionsResponse.ok)throw new Error("Lecture du portefeuille refusée ("+portfolioResponse.status+"/"+positionsResponse.status+").");
      const [p,items]=await Promise.all([portfolioResponse.json(),positionsResponse.json()]);
      setPortfolio(Array.isArray(p)?p[0]||null:null);setPositions(Array.isArray(items)?items:[]);setLastRefresh(new Date().toLocaleTimeString("fr-FR"));
      if(Array.isArray(p)&&p[0]){setCapitalDraft(String(p[0].initial_capital));setCurrencyDraft(p[0].currency); }
    }catch(error){if(error instanceof Error&&error.message.includes("Session expirée")){saveSession(null);setNotice(error.message);}else setNotice(error instanceof Error?error.message:"Erreur de lecture.");}
    finally{setLoading(false);}
  },[session,baseUrl,publishableKey,engineId,saveSession]);

  useEffect(()=>{if(!session)return;void loadPortfolio();const timer=window.setInterval(()=>void loadPortfolio(),20000);return()=>window.clearInterval(timer);},[session,loadPortfolio]);

  const saveCapital=async()=>{
    if(!portfolio||!session||!baseUrl||!publishableKey)return;
    const value=Number(capitalDraft);
    if(!Number.isFinite(value)||value<=0){setNotice("Le capital initial doit être un nombre positif.");return;}
    if(currencyDraft!==portfolio.currency&&positions.length){setNotice("Devise verrouillée : une conversion de l’historique et des positions est nécessaire.");return;}
    if(currencyDraft!==portfolio.currency&&!capitalDraft.trim()){setNotice("Saisis le capital initial exprimé dans la nouvelle devise avant de valider.");return;}
    setCapitalBusy(true);setNotice("");
    try{
      const response=await fetch(baseUrl+"/rest/v1/virtual_portfolios?engine_id=eq."+engineId,{method:"PATCH",headers:{apikey:publishableKey,Authorization:"Bearer "+session.access_token,"Content-Type":"application/json",Prefer:"return=representation"},body:JSON.stringify({initial_capital:value,currency:currencyDraft,updated_at:new Date().toISOString()}),cache:"no-store"});
      const rows=await response.json().catch(()=>[]);
      if(!response.ok)throw new Error("Modification du capital refusée ("+response.status+").");
      if(Array.isArray(rows)&&rows[0]){setPortfolio(rows[0]);setCurrencyDraft(rows[0].currency);setCapitalDraft(String(rows[0].initial_capital));}
      setNotice("Capital initial et devise enregistrés.");
    }catch(error){setNotice(error instanceof Error?error.message:"Erreur de sauvegarde");}
    finally{setCapitalBusy(false);}
  };

  const openPositions=useMemo(()=>positions.filter(p=>p.status==="OPEN"),[positions]);
  const closedPositions=useMemo(()=>positions.filter(p=>p.status==="CLOSED_TP"||p.status==="CLOSED_SL"),[positions]);
  const totalPositions=openPositions.length+closedPositions.length;
  const floating=openPositions.reduce((sum,p)=>sum+n(p.floating_pnl),0);
  const realized=n(portfolio?.realized_pnl);
  const equity=n(portfolio?.initial_capital)+realized+floating;

  if(!authReady)return <div className="vp-card"><span className="vp-muted">Initialisation du coffre virtuel…</span></div>;

  return <section className="vp-card" aria-label={"Portefeuille virtuel "+engineId}>
    <div className="vp-heading"><div><span className="vp-kicker">{engineId==="DERIV"?"DERIV INTELLIGENCE":"QUANT 1"} · CAPITAL SIMULÉ</span><h3>PORTFEUILLE VIRTUEL</h3><p>Positions issues exclusivement des signaux confirmés. Aucun ordre réel.</p><p>Unités virtuelles normalisées (point_value = 1), sans réplication des contrats ni des frais réels Deriv.</p></div><span className="vp-tag">PAPER ONLY</span></div>
    {!session?<div className="vp-auth">
      <div><b>Accès privé au portefeuille</b><p>Connexion par e-mail réservée au propriétaire autorisé. Aucun autre compte ne peut être créé dans cette application.</p></div>
      <label>E-mail du propriétaire autorisé<input type="email" autoComplete="email" value={email} readOnly disabled={otpSent}/></label>
      {otpSent&&<label>Code e-mail à 6 chiffres (si fourni)<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,"").slice(0,6))} placeholder="000000"/></label>}
      <div className="vp-actions">{!otpSent?<button onClick={requestOtp} disabled={busy}>{busy?"ENVOI…":"ENVOYER LE CODE"}</button>:<><button onClick={verifyOtp} disabled={busy||otp.length!==6}>{busy?"VÉRIFICATION…":"VÉRIFIER ET OUVRIR"}</button><button className="vp-quiet" onClick={()=>{setOtpSent(false);setOtp("");}}>Changer d'adresse</button></>}</div>
    </div>:!portfolio?<div className="vp-locked"><b>Compte connecté · {session.email}</b><p>Ce compte n'est pas encore associé au portefeuille {engineId}. L'accès reste fermé tant que le propriétaire n'a pas été attribué côté administration.</p><button className="vp-quiet" onClick={signOut}>SE DÉCONNECTER</button></div>:<>
      <div className="vp-account"><span>{session.email}</span><button className="vp-quiet" onClick={signOut}>DÉCONNEXION</button></div>
      <div className="vp-metrics">
        <div className="vp-capital"><small>CAPITAL INITIAL · {currencyDraft}</small><div className="vp-edit"><input type="number" min="1" step="any" value={capitalDraft} onChange={e=>setCapitalDraft(e.target.value)}/><button onClick={saveCapital} disabled={capitalBusy||!capitalDraft.trim()||(Number(capitalDraft)===n(portfolio.initial_capital)&&currencyDraft===portfolio.currency)}>{capitalBusy?"…":"ENREGISTRER"}</button></div></div>
        <div><small>RÉSULTAT RÉALISÉ</small><b className={realized>=0?"vp-positive":"vp-negative"}>{fmt(realized,portfolio.currency)}</b></div>
        <div><small>POSITIONS OUVERTES</small><b>{openPositions.length}</b></div>
        <div><small>RÉSULTAT LATENT</small><b className={floating>=0?"vp-positive":"vp-negative"}>{fmt(floating,portfolio.currency)}</b></div>
        <div><small>ÉQUITÉ VIRTUELLE</small><b>{fmt(equity,portfolio.currency)}</b></div>
      </div>
      <div className="vp-settings"><label>DEVISE DU PORTEFEUILLE<select value={currencyDraft} onChange={e=>{setCurrencyDraft(e.target.value as Currency);setCapitalDraft("");}} disabled={positions.length>0}>{(["XOF","EUR","USD"] as Currency[]).map(c=><option key={c} value={c}>{c}</option>)}</select></label><span>{positions.length?"Devise verrouillée tant qu'une position ou un historique existe.":"Si tu changes de devise, ressaisis le capital initial dans cette devise puis enregistre."}</span><small>Actualisé {lastRefresh||"—"} · {loading?"Synchronisation…":"Synchronisation automatique 20 s"}</small></div>
      <div className="vp-overview" aria-label="Synthèse des positions"><div className="vp-overview-item"><small>POSITIONS AU TOTAL</small><strong>{totalPositions}</strong><span>Signaux + historique</span></div><div className="vp-overview-item"><small>SIGNAUX ACTIFS</small><strong>{openPositions.length}</strong><span>Positions ouvertes</span></div><div className="vp-overview-item"><small>HISTORIQUE</small><strong>{closedPositions.length}</strong><span>TP ou SL touché</span></div></div>
      {view==="active"?<div className="vp-list"><div className="vp-subhead"><b>POSITIONS ACTIVES</b><span>{openPositions.length}</span></div>{openPositions.length?openPositions.map(p=><div className="vp-position" key={p.id}><div><small className="vp-market-label">MARCHÉ CONCERNÉ</small><b>{p.symbol} · {p.side==="BUY"?"ACHAT":"VENTE"}</b><small>Ouverte {new Date(p.opened_at).toLocaleString("fr-FR")} · Taille gérée par le moteur de risque</small></div><div><span>Entrée {n(p.entry).toLocaleString("fr-FR")} · Cours {n(p.current_price).toLocaleString("fr-FR")}</span><span>SL {n(p.stop_loss).toLocaleString("fr-FR")} · TP {n(p.take_profit).toLocaleString("fr-FR")}</span></div><strong className={n(p.floating_pnl)>=0?"vp-positive":"vp-negative"}>{fmt(n(p.floating_pnl),portfolio.currency)}</strong></div>):<div className="vp-empty">Aucune position ouverte. Les signaux confirmés seront ajoutés automatiquement par le moteur.</div>}</div>:<div className="vp-list"><div className="vp-subhead"><b>HISTORIQUE DES POSITIONS CLÔTURÉES</b><span>{closedPositions.length}</span></div>{closedPositions.length?closedPositions.map(p=><div className="vp-position" key={p.id}><div><small className="vp-market-label">MARCHÉ CONCERNÉ</small><b>{p.symbol} · {p.side==="BUY"?"ACHAT":"VENTE"}</b><small>{statusLabel(p.status)} · {p.closed_at?new Date(p.closed_at).toLocaleString("fr-FR"):"—"}</small></div><div><span>Entrée {n(p.entry).toLocaleString("fr-FR")} · Sortie {n(p.close_price).toLocaleString("fr-FR")}</span><span>SL {n(p.stop_loss).toLocaleString("fr-FR")} · TP {n(p.take_profit).toLocaleString("fr-FR")}</span></div><strong className={n(p.realized_pnl)>=0?"vp-positive":"vp-negative"}>{fmt(n(p.realized_pnl),portfolio.currency)}</strong></div>):<div className="vp-empty">Aucune position clôturée dans cet historique.</div>}</div>}
    </>}
    {notice&&<p className="vp-notice" role="status">{notice}</p>}
  </section>;
}
