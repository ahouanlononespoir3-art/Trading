"use client";
import { useMemo, useState } from "react";
import { getSupportedTradingViewMarkets, getTradingViewSymbol } from "../../src/lib/market-sources";
import "./tradingview.css";

// Use the repository's exact verified TradingView symbol catalogue; never alias
// standard and 1-second indices to the same instrument.
const symbols = getSupportedTradingViewMarkets().flatMap((label) => {
  const value = getTradingViewSymbol(label);
  return value ? [{ label, value }] : [];
});
const frames = [{label:"1 min",value:"1"},{label:"5 min",value:"5"},{label:"15 min",value:"15"},{label:"1 h",value:"60"},{label:"4 h",value:"240"},{label:"1 jour",value:"D"}];

export default function TradingViewWorkspace(){
 const [symbol,setSymbol]=useState(symbols[2].value);
 const [frame,setFrame]=useState("15");
 const [theme,setTheme]=useState<"dark"|"light">("dark");
 const selected=symbols.find(s=>s.value===symbol)?.label ?? "Marché sélectionné";
 const src=useMemo(()=> "https://s.tradingview.com/widgetembed/?"+
   new URLSearchParams({symbol,interval:frame,theme,style:"1",locale:"fr",toolbar_bg:theme==="dark"?"#101923":"#f1f5f9",enable_publishing:"false",hide_top_toolbar:"false",hide_side_toolbar:"false",allow_symbol_change:"true",save_image:"false",calendar:"false",details:"false",hotlist:"false",studies:"[]",withdateranges:"true"}).toString(),[symbol,frame,theme]);
 return <main className="tv-workspace">
  <header className="tv-heading"><div><span>ESPACE 01 · ANALYSE MANUELLE</span><h1>TradingView</h1><p>Graphiques, indicateurs et tracés personnels. Cet espace reste indépendant des moteurs de signaux.</p></div><span className="tv-readonly">OUTIL D’ANALYSE</span></header>
  <section className="tv-controls">
   <label>Marché<select value={symbol} onChange={e=>setSymbol(e.target.value)}>{symbols.map((s,i)=><option key={i} value={s.value}>{s.label}</option>)}</select></label>
   <div className="tv-frames"><span>UNITÉ DE TEMPS</span>{frames.map(f=><button key={f.value} className={frame===f.value?"chosen":""} onClick={()=>setFrame(f.value)}>{f.label}</button>)}</div>
   <button className="tv-theme" onClick={()=>setTheme(t=>t==="dark"?"light":"dark")}>Thème {theme==="dark"?"clair":"sombre"}</button>
  </section>
  <section className="tv-chart"><div className="tv-chart-title"><b>{selected}</b><span>Graphique TradingView intégré</span></div><iframe title="Graphique TradingView interactif" src={src} allowFullScreen loading="eager"/></section>
  <p className="tv-note">Les symboles Deriv affichés dépendent de la disponibilité du fournisseur TradingView. Si un symbole n’est pas reconnu, utilise la recherche intégrée au graphique. Les analyses et tracés effectués ici ne valident aucun signal DERIV ou QUANT 1.</p>
 </main>;
}