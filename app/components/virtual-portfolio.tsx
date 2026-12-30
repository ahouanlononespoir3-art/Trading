"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import "./virtual-portfolio.css";
import PortfolioAuth from "./portfolio-auth";
type Engine="DERIV"|"QUANT_1";
type Position={id:string;symbol:string;side:"BUY"|"SELL";entry:number;stop_loss:number;take_profit:number;current_price:number;exposure_value:number;risk_to_stop:number;floating_pnl:number;realized_pnl:number|null;status:string;opened_at:string;closed_at:string|null;close_price:number|null;close_reason:string|null};
type Portfolio={engine_id:Engine;initial_capital:number;currency:"XOF"|"EUR"|"USD";realized_pnl:number;updated_at:string;equity?:number;peak_equity?:number;drawdown_percent?:number;open_risk?:number;risk_limit_percent?:number};
const num=(x:any)=>Number(x??0);
const money=(x:number,c:string)=>new Intl.NumberFormat("fr-FR",{style:"currency",currency:c,maximumFractionDigits:c==="XOF"?0:2}).format(Number.isFinite(x)?x:0);
const amount=(x:number)=>new Intl.NumberFormat("fr-FR",{maximumFractionDigits:2}).format(Number.isFinite(x)?x:0);
function VirtualPortfolioContent({engineId,view="active"}:{engineId:Engine;view?:"active"|"history"}) {
 const [portfolio,setPortfolio]=useState<Portfolio|null>(null),[positions,setPositions]=useState<Position[]>([]),[error,setError]=useState(""),[loading,setLoading]=useState(true),[updated,setUpdated]=useState("");
 const [currencyTarget,setCurrencyTarget]=useState<Portfolio["currency"]>("USD"),[currencyBusy,setCurrencyBusy]=useState(false),[currencyMessage,setCurrencyMessage]=useState("");
 const load=useCallback(async()=>{try{const r=await fetch("/api/portfolio?engineId="+encodeURIComponent(engineId),{cache:"no-store"});if(!r.ok)throw new Error("Portefeuille momentanément indisponible ("+r.status+").");const d=await r.json();setPortfolio(d?.portfolio??null);setPositions(Array.isArray(d?.positions)?d.positions:[]);setUpdated(new Date().toLocaleTimeString("fr-FR"));setError("")}catch(e){setError(e instanceof Error?e.message:"Erreur de lecture")}finally{setLoading(false)}},[engineId]);
 useEffect(()=>{void load();const t=setInterval(()=>void load(),30000);return()=>clearInterval(t)},[load]);
 useEffect(()=>{if(portfolio?.currency)setCurrencyTarget(portfolio.currency)},[portfolio?.currency]);
 const changeCurrency=async()=>{if(!portfolio||currencyTarget===portfolio.currency)return;setCurrencyBusy(true);setCurrencyMessage("");try{const r=await fetch("/api/portfolio/currency",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({engineId,targetCurrency:currencyTarget})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Conversion refusée.");setCurrencyMessage(d.changed?("Conversion "+d.from_currency+" → "+d.to_currency+" au taux "+Number(d.fx_rate).toPrecision(7)+" · cours du "+d.fx_date+"."): "Le portefeuille utilise déjà cette devise.");await load()}catch(e){setCurrencyMessage(e instanceof Error?e.message:"Conversion impossible.")}finally{setCurrencyBusy(false)}};
 const open=useMemo(()=>positions.filter(p=>p.status==="OPEN"),[positions]),closed=useMemo(()=>positions.filter(p=>p.status==="CLOSED_TP"||p.status==="CLOSED_SL"||p.status==="CLOSED_OTHER"),[positions]);
 const floating=open.reduce((s,p)=>s+num(p.floating_pnl),0),realized=num(portfolio?.realized_pnl),equity=num(portfolio?.initial_capital)+realized+floating;
 const exposure=open.reduce((s,p)=>s+num(p.exposure_value),0);
 const today=new Date().toLocaleDateString("en-CA");
 const realizedToday=closed.filter(p=>p.closed_at&&new Date(p.closed_at).toLocaleDateString("en-CA")===today).reduce((s,p)=>s+num(p.realized_pnl),0);
 const dailyLoss=Math.max(0,-(Math.min(0,realizedToday)+Math.min(0,floating)));
 const dailyLossPct=equity>0?dailyLoss/equity*100:0;
 const drawdownFallback=useMemo(()=>{const initial=num(portfolio?.initial_capital);if(initial<=0)return 0;let curve=initial,peak=initial,maxDrawdown=0;const chronological=[...closed].filter(p=>p.closed_at).sort((a,b)=>Date.parse(a.closed_at!)-Date.parse(b.closed_at!));for(const position of chronological){curve+=num(position.realized_pnl);peak=Math.max(peak,curve);maxDrawdown=Math.max(maxDrawdown,(peak-curve)/Math.max(peak,1)*100);}peak=Math.max(peak,equity);maxDrawdown=Math.max(maxDrawdown,(peak-equity)/Math.max(peak,1)*100);return maxDrawdown;},[portfolio?.initial_capital,closed,equity]);
 const drawdownPct=Number.isFinite(num(portfolio?.drawdown_percent))?num(portfolio?.drawdown_percent):drawdownFallback;
 const openRisk=open.reduce((s,p)=>s+num(p.risk_to_stop),0);
 const riskUsePct=equity>0?openRisk/equity*100:0;
 const riskLimitPct=Math.max(0.25,num(portfolio?.risk_limit_percent)||2);
 const chronological=useMemo(()=>[...closed].filter(p=>p.closed_at).sort((a,b)=>Date.parse(a.closed_at!)-Date.parse(b.closed_at!)),[closed]);
 const curveValues=useMemo(()=>{let v=num(portfolio?.initial_capital);const values=[v];for(const p of chronological){v+=num(p.realized_pnl);values.push(v);}values.push(equity);return values;},[portfolio?.initial_capital,chronological,equity]);
 const curvePath=useMemo(()=>{if(curveValues.length<2)return "";const lo=Math.min(...curveValues),hi=Math.max(...curveValues),span=Math.max(hi-lo,Math.abs(hi)*.0001,1);return curveValues.map((v,i)=>{const x=12+i/(curveValues.length-1)*476,y=100-(v-lo)/span*78;return (i?"L":"M")+x.toFixed(1)+" "+y.toFixed(1);}).join(" ");},[curveValues]);
 const curveArea=curvePath?curvePath+" L 488 112 L 12 112 Z":"";
 const recent=useMemo(()=>[...positions].sort((a,b)=>Date.parse(b.closed_at||b.opened_at)-Date.parse(a.closed_at||a.opened_at)).slice(0,5),[positions]);
 const shown=view==="history"?closed:open;
 return <section className="vp-card" aria-label={"Portefeuille virtuel "+engineId}>
  <div className="vp-heading"><div><span className="vp-kicker">{engineId==="DERIV"?"DERIV INTELLIGENCE":"QUANT 1"} · SIMULATION</span><h2>{view==="history"?"Historique des positions":"Portefeuille simulé"}</h2></div><span className="vp-muted">ACCÈS PRIVÉ · LECTURE SEULE</span></div>
  {loading?<p className="vp-muted">Chargement…</p>:error?<p role="alert">{error}</p>:!portfolio?<p className="vp-muted">Portefeuille en attente d’initialisation.</p>:<>
   {view==="active"&&<div className="vp-currency-control"><div><b>Devise du portefeuille</b><small>Conversion FX réelle · taux daté · historique conservé</small></div><select value={currencyTarget} onChange={e=>setCurrencyTarget(e.target.value as Portfolio["currency"])} aria-label="Devise cible"><option value="XOF">XOF</option><option value="EUR">EUR</option><option value="USD">USD</option></select><button type="button" disabled={currencyBusy||currencyTarget===portfolio.currency} onClick={changeCurrency}>{currencyBusy?"Conversion…":"Convertir"}</button>{currencyMessage&&<p role="status">{currencyMessage}</p>}</div>}
   {view==="active"&&<div className="vp-dashboard" aria-label="Résumé du portefeuille">
    <div className="vp-metric"><small>ÉQUITÉ SIMULÉE</small><strong>{money(equity,portfolio.currency)}</strong></div>
    <div className="vp-metric"><small>PNL RÉALISÉ NET</small><strong className={realized<0?"is-negative":realized>0?"is-positive":""}>{money(realized,portfolio.currency)}</strong></div>
    <div className="vp-metric vp-wide"><small>POSITIONS</small><strong>{open.length}</strong></div>
    <div className="vp-metric"><small>EXPOSITION TOTALE</small><strong>{money(exposure,portfolio.currency)}</strong></div>
    <div className="vp-metric"><small>PERTE JOURNALIÈRE</small><strong>{amount(dailyLossPct)}%</strong></div>
    <div className="vp-metric vp-wide"><small>DRAWDOWN</small><strong>{amount(drawdownPct)}%</strong></div>
   </div>}
   {view==="active"&&<div className="vp-insights">
    <section className="vp-insight-card"><div className="vp-insight-title"><b>COURBE DE CAPITAL</b><small>{closed.length} clôture(s) enregistrée(s)</small></div>{closed.length?<><svg className="vp-equity-chart" viewBox="0 0 500 125" role="img" aria-label="Courbe de capital reconstruite à partir des positions clôturées"><defs><linearGradient id={"vp-fill-"+engineId} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#9568ff" stopOpacity=".35"/><stop offset="100%" stopColor="#9568ff" stopOpacity="0"/></linearGradient></defs><path d={curveArea} fill={"url(#vp-fill-"+engineId+")"}/><path d={curvePath} fill="none" stroke="#a17bff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg><div className="vp-chart-caption"><span>Capital initial</span><b>{money(num(portfolio.initial_capital),portfolio.currency)}</b><span>Équité actuelle</span><b>{money(equity,portfolio.currency)}</b></div></>:<p className="vp-muted vp-empty-chart">La courbe apparaîtra après les premières positions clôturées.</p>}</section>
    <section className="vp-insight-card"><div className="vp-insight-title"><b>APERÇU DU RISQUE</b><small>Positions virtuelles ouvertes</small></div><p className="vp-muted">Dimensionnement adaptatif propre au moteur · unités virtuelles normalisées, non équivalentes à un contrat Deriv.</p><div className="vp-risk-row"><span>Exposition brute</span><b>{money(exposure,portfolio.currency)}</b></div><div className="vp-risk-row"><span>Risque théorique au SL</span><b>{money(openRisk,portfolio.currency)}</b></div><div className="vp-risk-row"><span>Utilisation du plafond de risque</span><b>{amount(riskUsePct)}% / {amount(riskLimitPct)}%</b></div><div className="vp-risk-track"><i style={{width:Math.min(100,riskUsePct/riskLimitPct*100)+"%"}}/></div><div className="vp-risk-row"><span>Perte journalière</span><b className={dailyLoss>0?"is-negative":""}>{money(dailyLoss,portfolio.currency)} · {amount(dailyLossPct)}%</b></div></section>
    <section className="vp-insight-card vp-activity"><div className="vp-insight-title"><b>ACTIVITÉ RÉCENTE</b><small>Derniers mouvements enregistrés</small></div>{recent.length?recent.map(p=><div className="vp-activity-row" key={"activity-"+p.id}><i className={p.status==="OPEN"?"activity-open":p.status==="CLOSED_TP"?"activity-win":"activity-loss"}/><div><b>{p.status==="OPEN"?"POSITION OUVERTE":p.status==="CLOSED_TP"?"SORTIE · TAKE PROFIT":p.status==="CLOSED_SL"?"SORTIE · STOP LOSS":p.status==="CLOSED_OTHER"?"SORTIE · AUTRE":"POSITION CLÔTURÉE"}</b><small>{p.symbol} · {new Date(p.closed_at||p.opened_at).toLocaleString("fr-FR")}</small></div><strong className={(p.status==="OPEN"?num(p.floating_pnl):num(p.realized_pnl))<0?"is-negative":"is-positive"}>{money(p.status==="OPEN"?num(p.floating_pnl):num(p.realized_pnl),portfolio.currency)}</strong></div>):<p className="vp-muted">Aucune activité enregistrée.</p>}</section>
   </div>}
   <div className="vp-positions">{shown.length?shown.map(p=><article className="vp-position" key={p.id}><div><b>{p.symbol}</b><small>{p.side==="BUY"?"ACHAT":"VENTE"} · {p.status==="OPEN"?"OUVERTE":p.status==="CLOSED_TP"?"TAKE PROFIT":p.status==="CLOSED_SL"?"STOP LOSS":"AUTRE SORTIE"}</small></div><div><small>Entrée</small><b>{num(p.entry).toLocaleString("fr-FR",{maximumFractionDigits:5})}</b></div><div><small>SL / TP</small><b>{num(p.stop_loss).toLocaleString("fr-FR",{maximumFractionDigits:5})} / {num(p.take_profit).toLocaleString("fr-FR",{maximumFractionDigits:5})}</b></div><div><small>{p.status==="OPEN"?"P/L latent":"P/L réalisé"}</small><b>{money(p.status==="OPEN"?num(p.floating_pnl):num(p.realized_pnl),portfolio.currency)}</b></div></article>):<p className="vp-muted">{view==="history"?"Aucune position clôturée pour le moment.":"Aucune position ouverte pour le moment."}</p>}</div>
   <footer className="vp-muted">Actualisé à {updated} · Données privées · lecture seule</footer>
  </>}
 </section>
}

export default function VirtualPortfolio(props:{engineId:Engine;view?:"active"|"history"}) { return <PortfolioAuth><VirtualPortfolioContent {...props}/></PortfolioAuth>; }
