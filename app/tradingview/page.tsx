"use client";
import { useMemo, useState } from "react";
import "./tradingview.css";

export default function TradingViewWorkspace(){
 const [theme,setTheme]=useState<"dark"|"light">("dark");
 const [interval,setInterval]=useState("15");
 const src=useMemo(()=>"https://s.tradingview.com/widgetembed/?"+new URLSearchParams({symbol:"NASDAQ:AAPL",interval,theme,style:"1",locale:"fr",toolbar_bg:theme==="dark"?"#0b1220":"#f1f5f9",enable_publishing:"false",hide_top_toolbar:"false",hide_side_toolbar:"false",allow_symbol_change:"true",save_image:"false",calendar:"false",details:"false",hotlist:"false",studies:"[]",withdateranges:"true",hide_volume:"false"}).toString(),[interval,theme]);
 return <main className="tv-workspace tv-clean-workspace">
  <header className="tv-heading"><div><h1>TradingView</h1><p>Recherche et graphiques des marchés disponibles directement dans TradingView.</p></div></header>
  <section className="tv-minimal-controls"><label>Unité de temps<select value={interval} onChange={e=>setInterval(e.target.value)}><option value="1">1 minute</option><option value="5">5 minutes</option><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="60">1 heure</option><option value="240">4 heures</option><option value="D">1 jour</option><option value="W">1 semaine</option><option value="M">1 mois</option></select></label><button className="tv-theme" onClick={()=>setTheme(t=>t==="dark"?"light":"dark")}>{theme==="dark"?"Thème clair":"Thème sombre"}</button></section>
  <section className="tv-chart tv-native-chart"><iframe title="Graphique TradingView avec recherche native de marchés" src={src} allowFullScreen loading="eager"/></section>
 </main>;
}
