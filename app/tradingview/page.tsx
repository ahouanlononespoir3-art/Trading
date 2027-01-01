"use client";
import {useMemo,useState} from "react";
const SYMBOLS=[
 {label:"Volatility 10 Index",symbol:"DERIV:VOLATILITY_10_INDEX"},
 {label:"Volatility 25 Index",symbol:"DERIV:VOLATILITY_25_INDEX"},
 {label:"Volatility 50 Index",symbol:"DERIV:VOLATILITY_50_INDEX"},
 {label:"Volatility 75 Index",symbol:"DERIV:VOLATILITY_75_INDEX"},
 {label:"Volatility 100 Index",symbol:"DERIV:VOLATILITY_100_INDEX"},
 {label:"Volatility 10 (1s) Index",symbol:"DERIV:VOLATILITY_10_1S_INDEX"},
 {label:"Volatility 25 (1s) Index",symbol:"DERIV:VOLATILITY_25_1S_INDEX"},
 {label:"Volatility 50 (1s) Index",symbol:"DERIV:VOLATILITY_50_1S_INDEX"},
 {label:"Volatility 75 (1s) Index",symbol:"DERIV:VOLATILITY_75_1S_INDEX"},
 {label:"Volatility 100 (1s) Index",symbol:"DERIV:VOLATILITY_100_1S_INDEX"},
 {label:"Boom 1000 Index",symbol:"DERIV:BOOM_1000_INDEX"},
 {label:"Crash 1000 Index",symbol:"DERIV:CRASH_1000_INDEX"},
 {label:"Jump 100 Index",symbol:"DERIV:JUMP_100_INDEX"},
 {label:"Step Index",symbol:"DERIV:STEP_INDEX"}
] as const;
export default function TradingViewWorkspace(){
 const [symbol,setSymbol]=useState<string>("DERIV:VOLATILITY_75_INDEX");
 const [interval,setInterval]=useState("15");
 const params=useMemo(()=>new URLSearchParams({symbol,interval,theme:"dark",style:"1",locale:"fr",enable_publishing:"false",allow_symbol_change:"true",save_image:"false",calendar:"false",details:"false",hotlist:"false",studies:"[]",withdateranges:"true",hide_volume:"true",timezone:"Etc/UTC"}),[symbol,interval]);
 const label=SYMBOLS.find(x=>x.symbol===symbol)?.label||symbol;
 return <main className="tvPage"><header className="tvHeader"><div><small>DERIV INTELLIGENCE / GRAPHIQUE OFFICIEL</small><h1>TradingView</h1><p>Analyse des indices Deriv · {label}</p></div><div className="tvControls"><label>Marché<select value={symbol} onChange={e=>setSymbol(e.target.value)}>{SYMBOLS.map(s=><option key={s.symbol} value={s.symbol}>{s.label}</option>)}</select></label><label>Unité de temps<select value={interval} onChange={e=>setInterval(e.target.value)}><option value="1">1 min</option><option value="5">5 min</option><option value="15">15 min</option><option value="60">1 heure</option><option value="240">4 heures</option><option value="D">1 jour</option></select></label></div></header><section className="tvChart"><iframe title={"Graphique TradingView officiel "+label} src={"https://s.tradingview.com/widgetembed/?"+params.toString()} allow="clipboard-write;fullscreen" allowFullScreen/><div className="tvAttribution"><a href={"https://www.tradingview.com/symbols/"+symbol.replace(":","-")+"/"} target="_blank" rel="noopener noreferrer">Graphique {symbol.replace("DERIV:","")} sur TradingView</a><span>Données et graphique fournis par TradingView · analyse uniquement</span></div></section><footer>Le graphique TradingView est indépendant du moteur de signaux. Les simulations et les positions virtuelles restent gérées par DERIV Intelligence.</footer><style jsx>{`
 .tvPage{min-height:calc(100vh - 55px);background:#080a10;color:#edf0fb;padding:18px clamp(12px,2vw,28px);font-family:Inter,system-ui,sans-serif;display:flex;flex-direction:column;gap:13px}.tvHeader{display:flex;align-items:center;justify-content:space-between;gap:18px;padding:8px 2px}.tvHeader small{font-size:8px;letter-spacing:1.4px;color:#a18be2;font-weight:800}.tvHeader h1{font-size:21px;margin:5px 0}.tvHeader p{font-size:10px;color:#909ab0;margin:0}.tvControls{display:flex;gap:9px;flex-wrap:wrap}.tvControls label{display:grid;gap:5px;color:#8f99b1;font-size:8px;letter-spacing:.8px;text-transform:uppercase}.tvControls select{min-width:170px;background:#111522;border:1px solid #35304f;border-radius:7px;color:#e6e0fa;padding:10px;font-size:10px}.tvChart{min-height:560px;height:calc(100dvh - 230px);display:flex;flex-direction:column;border:1px solid #282b40;border-radius:10px;overflow:hidden;background:#0b0e17}.tvChart iframe{width:100%;height:100%;min-height:520px;border:0;flex:1}.tvAttribution{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 12px;border-top:1px solid #24283a;background:#0d111b;font-size:8px;color:#7e88a0}.tvAttribution a{color:#a99aff;text-decoration:none}.tvPage footer{font-size:9px;color:#727e98;line-height:1.6;padding:0 2px}@media(max-width:700px){.tvHeader{align-items:flex-start;flex-direction:column}.tvControls{width:100%}.tvControls label{flex:1;min-width:135px}.tvControls select{min-width:0;width:100%}.tvChart{height:calc(100dvh - 270px);min-height:490px}.tvChart iframe{min-height:450px}.tvAttribution{align-items:flex-start;flex-direction:column}}
 `}</style></main>
}