"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { evaluateStrategies } from "../../src/lib/engine/strategies";
import type { MarketCandle, StrategyEvaluation } from "../../src/lib/engine/types";
import { runWalkForwardBacktest, type WalkForwardBacktestResult } from "../../src/lib/engine/backtest";
import { buildPortfolioRiskPlan } from "../../src/lib/engine/portfolio-risk";
import { runQuantMlResearch, type QuantMlResearchResult } from "../../src/lib/engine/quant-ml";
import { runNeuralResearch, type NeuralResearchResult } from "../../src/lib/engine/neural-research";
import { discoverStrategies, type StrategyDiscoveryResult } from "../../src/lib/engine/strategy-discovery";
import { classifyMarketRegime } from "../../src/lib/engine/market-regime";
import { replayPaperCandidates, type PaperReplayResult } from "../../src/lib/engine/paper-replay";
import "./quant.css";

type Market = { symbol:string; name:string; category:string; price:number|null; previous:number|null; epoch:number|null; ticks:number; candles:MarketCandle[] };
type UniverseScanRow = { symbol:string; name:string; category:string; timeframe:number; result:StrategyDiscoveryResult };
type UniverseScanTask = { symbol:string; timeframe:number };
type NodeKey = "feed"|"regime"|"statistics"|"ml"|"risk"|"decision"|"execution";
const NODE_INFO:Record<NodeKey,{title:string;detail:string;status:string}> = {
  feed:{title:"Market Data Feed",detail:"Flux public Deriv en lecture seule : catalogue réel, ticks et bougies OHLC. Les données périmées sont écartées.",status:"DONNÉES"},
  regime:{title:"Market Regime Engine",detail:"Classe les conditions observées : tendance, range ou volatilité élevée. Le diagnostic reste descriptif tant que l'échantillon est insuffisant.",status:"RÉGIME"},
  statistics:{title:"Statistical Engine",detail:"Calcule les indicateurs et les comportements statistiques à partir des bougies clôturées. Aucune donnée future n'est utilisée.",status:"STATISTIQUES"},
  ml:{title:"Machine Learning Research",detail:"Espace réservé aux modèles entraînés et validés chronologiquement. Aucun modèle non évalué n'influence actuellement les candidats.",status:"RECHERCHE"},
  risk:{title:"Risk Engine",detail:"Contrôle les distances théoriques SL/TP et les contraintes de risque. Pas d'allocation réelle ni d'ordre envoyé.",status:"RISQUE"},
  decision:{title:"Quant Decision Engine",detail:"Confronte les sorties des moteurs et conserve uniquement les candidats produits par le moteur déterministe existant. Aucun score de confiance fictif.",status:"DÉCISION"},
  execution:{title:"Execution Gateway",detail:"Désactivée. Le terminal affiche des analyses et des candidats uniquement. Aucun ordre réel ou automatique n'est transmis.",status:"DÉSACTIVÉ"}
};
const fmt=(n:number|null)=>n===null?"—":n.toLocaleString("fr-FR",{maximumFractionDigits:5});

type NeuralNetworkInspectorProps = { result: NeuralResearchResult; trained: boolean };
function NeuralNetworkInspector({ result, trained }: NeuralNetworkInspectorProps) {
  const [rotation,setRotation]=useState({x:-0.12,y:0.28});
  const [selected,setSelected]=useState<{layer:number;index:number}|null>({layer:1,index:0});
  const drag=useRef<{x:number;y:number;rx:number;ry:number}|null>(null);
  const moved=useRef(false);
  const pressedNode=useRef<string|null>(null);
  const layerNames=result.architecture.map((_,index)=>index===0?"ENTRÉES":index===result.architecture.length-1?"SORTIE":"COUCHE DENSE "+index);
  const featureNames=["Momentum 1","Momentum 3","Momentum 8","Volatilité 10","Position range","Corps bougie"];
  const values=result.layerActivations??[];
  const nodes=useMemo(()=>{
    const cosY=Math.cos(rotation.y),sinY=Math.sin(rotation.y),cosX=Math.cos(rotation.x),sinX=Math.sin(rotation.x);
    return values.flatMap((layerValues,layer)=>layerValues.map((value,index)=>{
      const count=layerValues.length,angle=count===1?0:(index/count)*Math.PI*2;
      const x0=(layer-(values.length-1)/2)*155,y0=count===1?0:Math.sin(angle)*Math.min(108,52+count*2.8),z0=count===1?0:Math.cos(angle)*Math.min(108,52+count*2.8);
      const x1=x0*cosY-z0*sinY,z1=x0*sinY+z0*cosY;
      const y1=y0*cosX-z1*sinX,z2=y0*sinX+z1*cosX;
      const perspective=760/(760+z2);
      return {layer,index,value,x:450+x1*perspective,y:166+y1*perspective,r:10.5*perspective,depth:z2};
    }));
  },[values,rotation]);
  const selectedNode=selected?nodes.find(n=>n.layer===selected.layer&&n.index===selected.index):null;
  const selectedParameters=selectedNode&&selectedNode.layer>0?result.layerParameters?.[selectedNode.layer-1]:null;
  const incoming=selectedNode&&selectedParameters?selectedParameters.weights[selectedNode.index].map((weight,index)=>({index,weight,activation:values[selectedNode.layer-1]?.[index]??0,contribution:weight*(values[selectedNode.layer-1]?.[index]??0)})):[];
  const colors=["#58c7ff","#8a72ff","#53e8f5","#b08cff","#62aaff","#d2b5ff"];
  const onPointerDown=(event:ReactPointerEvent<SVGSVGElement>)=>{
    const target=event.target as Element;
    pressedNode.current=target.closest("[data-neuron]")?.getAttribute("data-neuron")??null;
    drag.current={x:event.clientX,y:event.clientY,rx:rotation.x,ry:rotation.y};moved.current=false;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove=(event:ReactPointerEvent<SVGSVGElement>)=>{
    if(!drag.current)return;
    const dx=event.clientX-drag.current.x,dy=event.clientY-drag.current.y;
    if(Math.abs(dx)+Math.abs(dy)>3)moved.current=true;
    setRotation({y:drag.current.ry+dx*.008,x:Math.max(-1.15,Math.min(1.15,drag.current.rx+dy*.006))});
  };
  const onPointerUp=()=>{
    if(!moved.current&&pressedNode.current){
      const [layer,index]=pressedNode.current.split(":").map(Number);
      if(Number.isInteger(layer)&&Number.isInteger(index))setSelected({layer,index});
    }
    drag.current=null;pressedNode.current=null;
  };
  return <div className="neural-3d-wrap">
    <div className="neural-3d-toolbar"><span>{trained ? "DEEP MLP ENTRAÎNÉ" : "APERÇU ARCHITECTURE · EN ATTENTE D’ENTRAÎNEMENT"} · {result.architecture.reduce((sum,n)=>sum+n,0)} NEURONES · {result.architecture.slice(1).reduce((sum,n,index)=>sum+n*result.architecture[index],0)} CONNEXIONS</span><button type="button" onClick={()=>{setRotation({x:-0.12,y:0.28});setSelected({layer:1,index:0});}}>RÉINITIALISER LA VUE</button></div>
    <svg className="neural-3d-canvas" viewBox="0 0 900 340" role="group" aria-label="Réseau neuronal 3D interactif. Faire glisser pour tourner et cliquer sur un neurone pour l'inspecter." onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
      <defs><radialGradient id="neural-bg"><stop offset="0%" stopColor="#17234b"/><stop offset="58%" stopColor="#0c1430"/><stop offset="100%" stopColor="#070b19"/></radialGradient><linearGradient id="neuron-core" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#e9fbff"/><stop offset="24%" stopColor="#77dfff"/><stop offset="62%" stopColor="#8b76ff"/><stop offset="100%" stopColor="#282d72"/></linearGradient><linearGradient id="neuron-edge"><stop stopColor="#69eaff"/><stop offset="50%" stopColor="#a78bfa"/><stop offset="100%" stopColor="#61a7ff"/></linearGradient><filter id="neuron-glow" x="-250%" y="-250%" width="600%" height="600%"><feGaussianBlur stdDeviation="4" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter><filter id="synapse-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.8" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
      <rect x="0" y="0" width="900" height="340" rx="14" fill="url(#neural-bg)"/>
      {values.slice(0,values.length-1).map((layerValues,layer)=>values[layer+1].map((_,nextIndex)=>layerValues.map((__,index)=>{
        const a=nodes.find(n=>n.layer===layer&&n.index===index),b=nodes.find(n=>n.layer===layer+1&&n.index===nextIndex);
        const weight=result.layerParameters?.[layer]?.weights[nextIndex]?.[index]??0;
        return a&&b?<g key={layer+"-"+index+"-"+nextIndex}><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={weight>=0?colors[layer%colors.length]:"#f08d8d"} strokeOpacity={Math.min(.82,.13+Math.abs(weight)*.2)} strokeWidth={Math.min(3,.55+Math.abs(weight)*.5)}/><title>Poids {weight.toFixed(5)} · {weight>=0?"positif":"négatif"}</title></g>:null;
      })))}
      {nodes.slice().sort((a,b)=>a.depth-b.depth).map(n=><g key={n.layer+"-"+n.index} data-neuron={n.layer+":"+n.index} role="button" tabIndex={0} aria-label={layerNames[n.layer]+" neurone "+(n.index+1)+", activation "+n.value.toFixed(4)} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();setSelected({layer:n.layer,index:n.index});}}} style={{cursor:"pointer"}}>
        <circle className="neuron-aura" cx={n.x} cy={n.y} r={n.r+8} fill={colors[n.layer%colors.length]} opacity={selected?.layer===n.layer&&selected?.index===n.index?".36":".16"}/>
        <circle className="neuron-core" cx={n.x} cy={n.y} r={n.r} fill="url(#neuron-core)" stroke={selected?.layer===n.layer&&selected?.index===n.index?"#ffffff":"url(#neuron-edge)"} strokeWidth={selected?.layer===n.layer&&selected?.index===n.index?2.5:1.4}/>
        <text x={n.x} y={n.y+3.5} textAnchor="middle" fill="#101735" fontSize="9" fontWeight="800">{n.index+1}</text><title>{layerNames[n.layer]} · neurone {n.index+1} · activation {n.value.toFixed(5)}</title>
      </g>)}
      {layerNames.map((name,i)=><text key={name} x={450+(i-(layerNames.length-1)/2)*155} y="318" textAnchor="middle" fill={colors[i%colors.length]} fontSize="10" fontWeight="700" letterSpacing="1.2">{name}</text>)}
    </svg>
    <div className="neural-3d-help">FAIRE GLISSER POUR ORIENTER · CLIQUER SUR UN NEURONE POUR VOIR SA FONCTION ET SON ACTIVATION</div>
    <div className="neural-neuron-detail">
      {selectedNode?<><div><small>{layerNames[selectedNode.layer]} · N° {selectedNode.index+1}</small><b>{selectedNode.layer===0?featureNames[selectedNode.index]??"Variable d'entrée":selectedNode.layer===values.length-1?"Probabilité directionnelle": "Neurone dense · activation tanh"}</b><span>{selectedNode.layer===0?"Entrée normalisée fournie au réseau.":selectedNode.layer===values.length-1?"Sortie sigmoïde : probabilité expérimentale de hausse de la prochaine bougie.":"Somme pondérée des activations précédentes, ajout du biais, puis activation tanh."}</span></div><strong>{selectedNode.value.toFixed(5)}</strong></>:<span>Sélectionner un neurone dans le graphe.</span>}
    </div>
    {selectedNode&&selectedNode.layer>0&&selectedParameters&&<div className="neural-weights"><div className="neural-weights-heading"><b>CALCUL INTERNE DU NEURONE</b><span>Biais : {selectedParameters.biases[selectedNode.index].toFixed(5)}</span></div><div className="neural-weight-list">{incoming.map(item=><div key={item.index}><span>Neurone précédent {item.index+1}</span><small>Activation {item.activation.toFixed(4)}</small><small>Poids {item.weight.toFixed(5)}</small><b>{item.contribution.toFixed(5)}</b></div>)}</div><p>Somme des contributions + biais → {selectedNode.layer===values.length-1?"sigmoïde":"tanh"} → activation affichée. {trained?"Les poids sont ceux réellement appris par ce modèle.":"Valeurs neutres de prévisualisation : aucun apprentissage n’a encore été effectué."}</p></div>}
  </div>;
}


export default function QuantTerminal(){
  const [timeframe,setTimeframe]=useState(60);
  const [markets,setMarkets]=useState<Market[]>([]);
  const [selected,setSelected]=useState("");
  const [connection,setConnection]=useState("CONNEXION…");
  const [notice,setNotice]=useState("Connexion au flux public Deriv en lecture seule.");
  const [node,setNode]=useState<NodeKey>("decision");
  const [evaluations,setEvaluations]=useState<StrategyEvaluation[]>([]);
  const [lastUpdate,setLastUpdate]=useState<number|null>(null);
  const [scanBusy,setScanBusy]=useState(false);
  const [backtest,setBacktest]=useState<WalkForwardBacktestResult|null>(null);
  const [backtestBusy,setBacktestBusy]=useState(false);
  const [paperReplay,setPaperReplay]=useState<PaperReplayResult|null>(null);
  const [paperBusy,setPaperBusy]=useState(false);
  const [mlResearch,setMlResearch]=useState<QuantMlResearchResult|null>(null);
  const [mlBusy,setMlBusy]=useState(false);
  const [neuralResearch,setNeuralResearch]=useState<NeuralResearchResult|null>(null);
  const neuralDisplayResult=useMemo<NeuralResearchResult>(()=>neuralResearch??(()=>{
    const architecture=[6,16,12,8,1];
    const layerActivations=architecture.map(size=>Array(size).fill(0));
    const layerParameters=architecture.slice(1).map((size,index)=>({
      weights:Array.from({length:size},()=>Array(architecture[index]).fill(0)),
      biases:Array(size).fill(0)
    }));
    return {
      status:"INSUFFICIENT_DATA" as const,architecture,trainSamples:0,validationSamples:0,testSamples:0,
      brierScore:null,baselineBrierScore:null,accuracyPercent:null,relativeBrierImprovementPercent:null,
      approvedForResearch:false,epochsTrained:0,bestValidationBrier:null,hiddenNeuronActivations:null,
      layerActivations,layerParameters,
      limitations:["Aperçu de l’architecture non entraînée : aucun poids ni aucune prédiction ne sont présentés comme appris."]
    };
  })(),[neuralResearch]);
  const [neuralBusy,setNeuralBusy]=useState(false);
  const [strategyDiscovery,setStrategyDiscovery]=useState<StrategyDiscoveryResult|null>(null);
  const [discoveryBusy,setDiscoveryBusy]=useState(false);
  const [universeResults,setUniverseResults]=useState<UniverseScanRow[]>([]);
  const [universeProgress,setUniverseProgress]=useState({completed:0,total:0,failed:0});
  const [universeVersion,setUniverseVersion]=useState(0);
  const [universeLastCompletedAt,setUniverseLastCompletedAt]=useState<number|null>(null);
  const [accountEquity,setAccountEquity]=useState(1000);
  const [tradeRiskPercent,setTradeRiskPercent]=useState(0.5);
  const [maxPortfolioRiskPercent,setMaxPortfolioRiskPercent]=useState(2);
  const [spreadCostR,setSpreadCostR]=useState(0);
  const [slippageCostRPerSide,setSlippageCostRPerSide]=useState(0);
  const [commissionCostRPerSide,setCommissionCostRPerSide]=useState(0);
  const socket=useRef<WebSocket|null>(null);
  const selectedRef=useRef("");
  const marketsRef=useRef<Market[]>([]);
  const chartRequest=useRef(9000);
  const historyRequestMapRef=useRef<Map<number,UniverseScanTask>>(new Map());
  const historyQueueRef=useRef<UniverseScanTask[]>([]);
  const tickSubscribedRef=useRef<Set<string>>(new Set());
  const historyReqIdRef=useRef(20000);
  const historyTimerRef=useRef<ReturnType<typeof setTimeout>|null>(null);
  const timeframeRef=useRef(timeframe);
  const costsRef=useRef({spread:spreadCostR,slippage:slippageCostRPerSide,commission:commissionCostRPerSide});
  const universeProgressRef=useRef(universeProgress);
  const [clock,setClock]=useState("");
  const [historyReceivedAt,setHistoryReceivedAt]=useState<number|null>(null);
  useEffect(()=>{selectedRef.current=selected},[selected]);
  useEffect(()=>{timeframeRef.current=timeframe},[timeframe]);
  useEffect(()=>{costsRef.current={spread:spreadCostR,slippage:slippageCostRPerSide,commission:commissionCostRPerSide}},[spreadCostR,slippageCostRPerSide,commissionCostRPerSide]);
  useEffect(()=>{universeProgressRef.current=universeProgress;if(universeProgress.total>0&&universeProgress.completed>=universeProgress.total)setUniverseLastCompletedAt(Date.now())},[universeProgress]);
  useEffect(()=>{marketsRef.current=markets},[markets]);
  useEffect(()=>{const timer=setInterval(()=>setClock(new Date().toISOString().slice(11,19)+" UTC"),1000);return()=>clearInterval(timer)},[]);

  useEffect(()=>{
    let disposed=false;
    const ws=new WebSocket("wss://api.derivws.com/trading/v1/options/ws/public");
    socket.current=ws;
    ws.onopen=()=>{if(disposed)return;setConnection("EN DIRECT");setNotice("Catalogue Deriv demandé. Les cours seront affichés uniquement après réception réelle.");ws.send(JSON.stringify({active_symbols:"brief",req_id:1}))};
    ws.onmessage=(event)=>{
      let msg:any;try{msg=JSON.parse(event.data)}catch{return}
      if(msg.error){const failedId=Number(msg.req_id);const failedTask=historyRequestMapRef.current.get(failedId);if(failedTask){historyRequestMapRef.current.delete(failedId);setUniverseProgress(p=>({...p,completed:p.completed+1,failed:p.failed+1}));}setNotice("Flux Deriv : "+msg.error.message);if(failedTask&&historyQueueRef.current.length){historyTimerRef.current=setTimeout(()=>{const next=historyQueueRef.current.shift();if(next&&ws.readyState===WebSocket.OPEN){const id=++historyReqIdRef.current;historyRequestMapRef.current.set(id,next);ws.send(JSON.stringify({ticks_history:next.symbol,end:"latest",count:1000,style:"candles",granularity:next.timeframe,req_id:id}));}},500);}return}
      if(msg.msg_type==="active_symbols"){
        const all=(msg.active_symbols||[]).filter((s:any)=>(s.underlying_symbol||s.symbol)&&!s.is_trading_suspended);
        const preferred=["Volatility 100 Index","Volatility 75 Index","Volatility 50 Index","Boom 500 Index","Crash 500 Index"];
        const ordered=[...preferred.map(name=>all.find((s:any)=>String(s.display_name||s.underlying_symbol_name)===name)).filter(Boolean),...all].filter((s:any,i,a)=>a.findIndex((x:any)=>(x.underlying_symbol||x.symbol)===(s.underlying_symbol||s.symbol))===i);
        const mapped:Market[]=ordered.map((s:any)=>({symbol:String(s.underlying_symbol||s.symbol),name:String(s.display_name||s.underlying_symbol_name||s.symbol),category:String(s.market_display_name||s.market||"Autres"),price:null,previous:null,epoch:null,ticks:0,candles:[]}));
        if(disposed)return;setMarkets(mapped);marketsRef.current=mapped;
        if(mapped.length){setSelected(mapped[0].symbol);selectedRef.current=mapped[0].symbol;ws.send(JSON.stringify({ticks:mapped[0].symbol,subscribe:1,req_id:100}));tickSubscribedRef.current.add(mapped[0].symbol);setUniverseResults([]);setUniverseProgress({completed:0,total:mapped.length,failed:0});setUniverseVersion(v=>v+1);setNotice(mapped.length+" marchés Deriv disponibles reconnus dans le catalogue. Le scan multi-marchés va démarrer.");}
        else setNotice("Aucun marché synthétique reconnu dans le catalogue reçu.");
      }
      if(msg.msg_type==="tick"&&msg.tick){
        const t=msg.tick,symbol=String(t.symbol||"");const price=Number(t.quote),epoch=Number(t.epoch);
        if(!Number.isFinite(price)||!Number.isFinite(epoch))return;
        setMarkets(old=>old.map(m=>m.symbol===symbol?{...m,previous:m.price??price,price,epoch,ticks:m.ticks+1}:m));
        setLastUpdate(Date.now());
      }
      if(msg.msg_type==="candles"){
        const candles=(msg.candles||[]).map((c:any)=>({epoch:Number(c.epoch),open:Number(c.open),high:Number(c.high),low:Number(c.low),close:Number(c.close)})).filter((c:any)=>[c.epoch,c.open,c.high,c.low,c.close].every(Number.isFinite));
        const requestId=Number(msg.req_id);
        if(requestId===chartRequest.current){const m=marketsRef.current.find(x=>x.symbol===selectedRef.current);if(m&&candles.length){setMarkets(old=>old.map(x=>x.symbol===m.symbol?{...x,candles}:x));setHistoryReceivedAt(Date.now());}}
        const scanTask=historyRequestMapRef.current.get(requestId);
        if(scanTask){historyRequestMapRef.current.delete(requestId);const market=marketsRef.current.find(x=>x.symbol===scanTask.symbol);if(market&&candles.length){if(scanTask.timeframe===timeframeRef.current)setMarkets(old=>old.map(x=>x.symbol===scanTask.symbol?{...x,candles}:x));const closed=candles.filter((c:any)=>c.epoch+scanTask.timeframe<=Math.floor(Date.now()/1000));const cost=costsRef.current;const result=discoverStrategies({symbol:scanTask.symbol,timeframeSeconds:scanTask.timeframe,candles:closed,costR:cost.spread+2*cost.slippage+2*cost.commission});const key=scanTask.symbol+"-"+scanTask.timeframe;setUniverseResults(old=>[...old.filter(x=>x.symbol+"-"+x.timeframe!==key),{symbol:scanTask.symbol,name:market.name,category:market.category,timeframe:scanTask.timeframe,result}]);}else{setUniverseProgress(p=>({...p,failed:p.failed+1}));}setUniverseProgress(p=>({...p,completed:p.completed+1}));if(historyQueueRef.current.length){historyTimerRef.current=setTimeout(()=>{const next=historyQueueRef.current.shift();if(next&&ws.readyState===WebSocket.OPEN){const id=++historyReqIdRef.current;historyRequestMapRef.current.set(id,next);ws.send(JSON.stringify({ticks_history:next.symbol,end:"latest",count:1000,style:"candles",granularity:next.timeframe,req_id:id}));}},500);}}
      }
    };
    ws.onerror=()=>{if(!disposed){setConnection("ERREUR");setNotice("Connexion au flux public indisponible.");}};
    ws.onclose=()=>{if(!disposed)setConnection("HORS LIGNE")};
    return()=>{disposed=true;if(historyTimerRef.current)clearTimeout(historyTimerRef.current);historyRequestMapRef.current.clear();historyQueueRef.current=[];socket.current=null;ws.close()};
  },[]);

  useEffect(()=>{
    if(!selected||!socket.current||socket.current.readyState!==WebSocket.OPEN)return;
    const refreshHistory=()=>{
      if(!socket.current||socket.current.readyState!==WebSocket.OPEN)return;
      const id=++chartRequest.current;
      setHistoryReceivedAt(null);
      if(!tickSubscribedRef.current.has(selected)){socket.current.send(JSON.stringify({ticks:selected,subscribe:1,req_id:++historyReqIdRef.current}));tickSubscribedRef.current.add(selected);}
      socket.current.send(JSON.stringify({ticks_history:selected,end:"latest",count:1000,style:"candles",granularity:timeframe,req_id:id}));
    };
    refreshHistory();
    const interval=setInterval(refreshHistory,25_000);
    setEvaluations([]);
    setBacktest(null);
    setPaperReplay(null);
    setNeuralResearch(null);
    setStrategyDiscovery(null);
    setMlResearch(null);
    setBacktestBusy(false);
    setPaperBusy(false);
    setNeuralBusy(false);
    setDiscoveryBusy(false);
    setMlBusy(false);
    return()=>clearInterval(interval);
  },[selected,timeframe]);

  useEffect(()=>{
    if(!universeVersion||!markets.length||!socket.current||socket.current.readyState!==WebSocket.OPEN)return;
    if(historyTimerRef.current)clearTimeout(historyTimerRef.current);
    historyRequestMapRef.current.clear();historyQueueRef.current=marketsRef.current.flatMap(m=>[60,300,900].map(tf=>({symbol:m.symbol,timeframe:tf})));
    setUniverseResults([]);setUniverseProgress({completed:0,total:historyQueueRef.current.length,failed:0});
    const next=historyQueueRef.current.shift();
    if(next){const id=++historyReqIdRef.current;historyRequestMapRef.current.set(id,next);socket.current.send(JSON.stringify({ticks_history:next.symbol,end:"latest",count:1000,style:"candles",granularity:next.timeframe,req_id:id}));}
  },[universeVersion,markets.length]);

  useEffect(()=>{
    if(!universeVersion||!markets.length)return;
    const interval=setInterval(()=>{const progress=universeProgressRef.current;if(progress.total>0&&progress.completed>=progress.total)setUniverseVersion(v=>v+1)},30*60*1000);
    return()=>clearInterval(interval);
  },[universeVersion,markets.length]);

  const active=markets.find(m=>m.symbol===selected);
  const sentiment=active?.price!==null&&active?.price!==undefined&&active?.previous!==null&&active?.previous!==undefined?(active.price>=active.previous?"HAUSSIER":"BAISSIER"):"EN ATTENTE";
  const change=active?.price!==null&&active?.price!==undefined&&active?.previous?((active.price-active.previous)/active.previous)*100:null;
  const closedCandles=useMemo(()=>active?.candles.filter(c=>c.epoch+timeframe<=Math.floor(Date.now()/1000))??[],[active?.candles,lastUpdate]);
  const runAnalysis=useCallback(()=>{
    if(!active?.price||!active.epoch||closedCandles.length<100){setNotice("Analyse indisponible : cours frais et au moins 100 bougies clôturées nécessaires.");return}
    setScanBusy(true);
    const now=Math.floor(Date.now()/1000);
    const receivedAt=historyReceivedAt===null?0:Math.floor(historyReceivedAt/1000);
    const result=evaluateStrategies({symbol:active.symbol,displayName:active.name,timeframeSeconds:timeframe,candles:active.candles,currentPrice:active.price,lastTickEpoch:active.epoch,receivedAt},now);
    setEvaluations(result);setScanBusy(false);setNotice("Analyse terminée. Les résultats sont des candidats non validés, pas des ordres.");
  },[active,closedCandles.length,historyReceivedAt]);
  const candidates=evaluations.filter(x=>x.candidate);
  const riskCandidates=candidates.flatMap(item=>item.candidate?[item.candidate]:[]);
  const portfolioRisk=useMemo(()=>buildPortfolioRiskPlan({equity:accountEquity,perTradeRiskPercent:tradeRiskPercent,maxPortfolioRiskPercent,candidates:riskCandidates}),[accountEquity,tradeRiskPercent,maxPortfolioRiskPercent,riskCandidates]);
  const runNeuralResearchModel=useCallback(()=>{
    if(closedCandles.length<300){setNotice("Réseau neuronal indisponible : 300 bougies clôturées minimum.");return}
    setNeuralBusy(true);
    const result=runNeuralResearch(closedCandles);
    setNeuralResearch(result);setNeuralBusy(false);
    setNotice(result.approvedForResearch?"Réseau neuronal accepté pour recherche uniquement ; aucune connexion aux signaux ou à l’exécution.":"Réseau neuronal non approuvé : baseline non dépassée ou données insuffisantes.");
  },[closedCandles]);
  const runStrategyDiscovery=useCallback(()=>{
    if(!active||closedCandles.length<400){setNotice("Découverte autonome indisponible : 400 bougies clôturées continues minimum.");return}
    setDiscoveryBusy(true);
    const costR=spreadCostR+2*slippageCostRPerSide+2*commissionCostRPerSide;
    const result=discoverStrategies({symbol:active.symbol,timeframeSeconds:timeframe,candles:closedCandles,costR});
    setStrategyDiscovery(result);setDiscoveryBusy(false);
    setNotice(result.selected?"Une stratégie a passé la validation chronologique et le stress des coûts. Elle reste en recherche et paper trading uniquement.":"Exploration terminée : aucune stratégie n'a satisfait tous les seuils hors échantillon. Aucune stratégie n'est promue.");
  },[active,closedCandles,timeframe,spreadCostR,slippageCostRPerSide,commissionCostRPerSide]);
  const runMlResearch=useCallback(()=>{
    if(closedCandles.length<250){setNotice("Recherche ML indisponible : 250 bougies clôturées minimum.");return}
    setMlBusy(true);
    const result=runQuantMlResearch(closedCandles);
    setMlResearch(result);setMlBusy(false);
    setNotice(result.approvedForResearch?"Modèle quantitatif accepté pour recherche uniquement ; il ne modifie pas les signaux.":"Modèle non approuvé : baseline non dépassée ou échantillon insuffisant.");
  },[closedCandles]);
  const runBacktest=useCallback(()=>{
    if(!active||closedCandles.length<150){setNotice("Backtest indisponible : au moins 150 bougies clôturées continues sont nécessaires.");return}
    setBacktestBusy(true);
    const result=runWalkForwardBacktest({symbol:active.symbol,displayName:active.name,timeframeSeconds:timeframe,candles:closedCandles,warmupFraction:0.5,foldCount:5,minimumCandles:150,costs:{spreadR:spreadCostR,slippageRPerSide:slippageCostRPerSide,commissionRPerSide:commissionCostRPerSide}});
    setBacktest(result);setBacktestBusy(false);
    setNotice(result.status==="COMPLETED"?"Walk-forward terminé sur des fenêtres chronologiques disjointes avec les coûts configurés.":"Historique insuffisant ou invalide pour le walk-forward.");
  },[active,closedCandles,timeframe,spreadCostR,slippageCostRPerSide,commissionCostRPerSide]);
  const runPaperReplay=useCallback(()=>{
    if(!riskCandidates.length){setNotice("Paper Trading indisponible : aucun candidat détecté. Lance d'abord une analyse.");return}
    if(closedCandles.length<2){setNotice("Paper Trading indisponible : historique OHLC insuffisant.");return}
    setPaperBusy(true);
    const costsR=spreadCostR+2*slippageCostRPerSide+2*commissionCostRPerSide;
    const result=replayPaperCandidates({candidates:riskCandidates,candles:closedCandles,costsR});
    setPaperReplay(result);setPaperBusy(false);
    setNotice(result.status==="COMPLETED"?"Replay Paper Trading terminé. Résultats historiques uniquement, sans ordre Deriv.":"Replay terminé sans trade clôturé ; consulte les positions en attente et les rejets.");
  },[riskCandidates,closedCandles,spreadCostR,slippageCostRPerSide,commissionCostRPerSide]);
  const chartSlice=useMemo(()=>closedCandles.slice(-65),[closedCandles]);
  const chartRange=useMemo(()=>({low:chartSlice.length?Math.min(...chartSlice.map(c=>c.low)):0,high:chartSlice.length?Math.max(...chartSlice.map(c=>c.high)):1}),[chartSlice]);
  const regime=useMemo(()=>classifyMarketRegime(closedCandles,50),[closedCandles]);
  const universeRanked=useMemo(()=>[...universeResults].sort((a,b)=>Number(Boolean(b.result.selected))-Number(Boolean(a.result.selected))||((b.result.selected?.holdout.expectancyR??-Infinity)-(a.result.selected?.holdout.expectancyR??-Infinity))),[universeResults]);
  const universeApproved=universeResults.filter(x=>x.result.selected!==null).length;
  const stats=[{label:"Marchés en direct",value:markets.filter(m=>m.price!==null&&m.epoch&&Date.now()/1000-m.epoch<20).length.toString(),sub:"Flux Deriv reçu"},{label:"Marchés analysés",value:universeResults.length.toString(),sub:"Sur "+markets.length+" marchés × 3 unités de temps"},{label:"Bougies disponibles",value:closedCandles.length.toString(),sub:"Marché sélectionné · M"+(timeframe/60)},{label:"Stratégies validées",value:universeApproved.toString(),sub:"Après holdout + stress"}];

  return <main className="quant-shell">
    <header className="quant-topbar"><Link href="/quant" className="quant-brand"><b>K</b><span>KRONOS <i>QUANT-AI</i><small>AGENTIC QUANT RESEARCH TERMINAL</small></span></Link><div className="quant-top-right"><span className="quant-clock">{clock||"— UTC"}</span><span className={"quant-connection "+(connection==="EN DIRECT"?"live":"")}>● {connection}</span><Link href="/" className="back-base">← Projet de base</Link></div></header>
    <div className="quant-context"><div><small>MARKET SENTIMENT</small><strong className={sentiment==="HAUSSIER"?"positive":sentiment==="BAISSIER"?"negative":""}>{sentiment}</strong><span>{active?.name||"En attente du catalogue"} · {change===null?"variation indisponible":(change>=0?"+":"")+change.toFixed(3)+"%"}</span></div><div className="market-pills"><small>MARCHÉS ACTIFS</small>{markets.slice(0,6).map(m=><button key={m.symbol} className={selected===m.symbol?"chosen":""} onClick={()=>setSelected(m.symbol)}><i/> {m.name.replace(" Index","")}</button>)}</div></div>
    <div className="quant-layout">
      <aside className="quant-sidebar">
        <section className="quant-card agent-status"><small>QUANT AGENT STATUS</small><h2 className={connection==="EN DIRECT"?"positive":""}>{connection}</h2><div className="quant-status-line"><span>Data pipeline</span><b>{markets.length?"ACTIF":"ATTENTE"}</b></div><div className="quant-status-line"><span>Execution gateway</span><b className="muted-status">DÉSACTIVÉ</b></div><div className="quant-status-line"><span>Model</span><b>Rule Engine v1</b></div><button className="quant-primary" onClick={runAnalysis} disabled={!active?.price||scanBusy}>LANCER L'ANALYSE QUANT</button><p className="quant-small-note">Recherche et simulation uniquement. Aucun ordre réel.</p></section>
        <section className="quant-card"><div className="quant-card-heading"><h3>QUANT OVERVIEW</h3><span>SESSION</span></div>{stats.map(s=><div className="quant-metric" key={s.label}><div><small>{s.label}</small><b>{s.value}</b></div><span>{s.sub}</span></div>)}<div className="quant-progress"><i style={{width:Math.min(100,closedCandles.length/1000*100)+"%"}}/></div><small className="quant-footnote">Profondeur historique : {closedCandles.length}/1 000 bougies M{timeframe/60}</small></section>
        <section className="quant-card"><h3>RESEARCH WORKSPACE</h3><div className="quant-status-line"><span>Backtesting</span><b>WALK-FORWARD</b></div><div className="quant-status-line"><span>Machine learning</span><b>À VALIDER</b></div><div className="quant-status-line"><span>Paper trading</span><b>NON ACTIVÉ</b></div><Link className="quant-secondary" href="/">Ouvrir le projet de base ↗</Link></section>
      </aside>
      <section className="quant-main">
        <section className="quant-card graph-card"><div className="quant-card-heading"><div><h3>QUANT NODE-GRAPH · DECISION ARCHITECTURE</h3><small>Cliquer sur un moteur pour inspecter son rôle</small></div><span className="architecture-tag">RESEARCH ONLY</span></div>
          <div className="node-graph">
            <svg viewBox="0 0 900 310" role="img" aria-label="Architecture des moteurs quantitatifs">
              <defs><marker id="q-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6" fill="none" stroke="#53d6a0" strokeWidth="1.2"/></marker></defs>
              <path d="M145 92 C205 92 205 60 270 60 M145 92 C205 92 205 150 270 150 M145 220 C205 220 205 150 270 150 M145 220 C205 220 205 250 270 250 M390 60 C455 60 455 150 520 150 M390 150 L520 150 M390 250 C455 250 455 150 520 150 M640 150 C700 150 700 92 755 92 M640 150 C700 150 700 220 755 220" fill="none" stroke="#53d6a0" strokeWidth="2" opacity=".8" markerEnd="url(#q-arrow)"/>
              <path d="M815 125 L815 190" stroke="#d8a75a" strokeWidth="2" fill="none"/>
              {[[24,60,121,64,"MARKET DATA"],[24,188,121,64,"SENTIMENT"],[270,28,120,64,"REGIME"],[270,118,120,64,"STATISTICS"],[270,218,120,64,"RISK ENGINE"],[520,118,120,64,"QUANT AI"],[755,60,120,64,"DECISION"],[755,188,120,64,"EXECUTION"]].map(([x,y,w,h,label],i)=><g key={i}><rect x={x as number} y={y as number} width={w as number} height={h as number} rx="10" fill={i===7?"#292a2c":"#142a27"} stroke={i===7?"#876d43":"#3c9e7a"} strokeWidth="1.5"/><text x={(x as number)+(w as number)/2} y={(y as number)+(h as number)/2+4} textAnchor="middle" fill="#dcece5" fontSize="13">{label as string}</text></g>)}
            </svg>
            <div className="node-buttons">{(["feed","regime","statistics","ml","risk","decision","execution"] as NodeKey[]).map(k=><button key={k} className={node===k?"node-selected":""} onClick={()=>setNode(k)}>{NODE_INFO[k].title}</button>)}</div>
          </div>
          <div className="node-inspector"><div><small>{NODE_INFO[node].status}</small><b>{NODE_INFO[node].title}</b></div><p>{NODE_INFO[node].detail}</p></div>
        </section>
        <section className="quant-card chart-card"><div className="quant-card-heading"><div><h3>LIVE MARKET CHART</h3><small>{active?.name||"Sélection d'un marché"} · M{timeframe/60} · OHLC Deriv</small></div><div className="chart-price">{fmt(active?.price??null)}</div></div><div className="quant-timeframes">{[60,300,900].map(tf=><button key={tf} className={timeframe===tf?"selected-timeframe":""} onClick={()=>setTimeframe(tf)}>M{tf/60}</button>)}</div><div className="quant-chart"><svg viewBox="0 0 660 240" preserveAspectRatio="none"><defs><pattern id="q-grid" width="66" height="48" patternUnits="userSpaceOnUse"><path d="M66 0H0V48" fill="none" stroke="#28343d" strokeWidth="1"/></pattern></defs><rect width="660" height="240" fill="url(#q-grid)"/>{chartSlice.map((c,i)=>{const lo=chartRange.low,hi=chartRange.high,r=hi-lo||1,y=(v:number)=>210-(v-lo)/r*185;const x=10+i*10;const up=c.close>=c.open;return <g key={c.epoch} stroke={up?"#52d99d":"#e07878"} fill={up?"#52d99d":"#e07878"}><path d={`M${x+3} ${y(c.high)} V${y(c.low)}`} strokeWidth="1"/><rect x={x} y={Math.min(y(c.open),y(c.close))} width="6" height={Math.max(1,Math.abs(y(c.open)-y(c.close)))} /></g>})}{!closedCandles.length&&<text x="330" y="120" fill="#82939e" textAnchor="middle" fontSize="12">En attente de 100+ bougies clôturées</text>}</svg></div><div className="quant-chart-footer"><span>{closedCandles.length} bougies clôturées reçues</span><span>{lastUpdate?"Dernier tick reçu":"En attente du premier tick"}</span></div></section>
        <section className="quant-card"><div className="quant-card-heading"><div><h3>MARKET REGIME DIAGNOSTICS</h3><small>{regime.explanation.join(" ")}</small></div><span className="architecture-tag">DESCRIPTIF</span></div><div className="quant-regime"><b>{regime.label.replaceAll("_"," ")}</b><div><span>Volatilité <strong>{regime.realizedVolatilityPercent.toFixed(3)} %</strong></span><span>Efficacité directionnelle <strong>{(regime.directionalEfficiency*100).toFixed(1)} %</strong></span><span>ATR relatif <strong>{regime.atrPercent.toFixed(3)} %</strong></span></div><p className="quant-small-note">{regime.explanation.join(" ")}</p></div></section>
        <section className="quant-card"><div className="quant-card-heading"><div><h3>DEEP NEURAL NETWORK LAB</h3><small>MLP profond 6 → 16 → 12 → 8 → 1 · rétropropagation · early stopping</small></div><span className="architecture-tag">NEURAL RESEARCH</span></div><div className="neural-architecture">{(neuralResearch?.architecture??[6,16,12,8,1]).map((size,index)=><Fragment key={index}>{index>0&&<i>→</i>}<div className="neural-layer"><small>{index===0?"INPUT":index===4?"OUTPUT":"HIDDEN "+index}</small><b>{size}</b><span>{index===0?"OHLC features":index===4?"direction prob.":"tanh neurons"}</span></div></Fragment>)}</div><button className="quant-secondary quant-run-backtest" onClick={runNeuralResearchModel} disabled={neuralBusy||closedCandles.length<300}>{neuralBusy?"ENTRAÎNEMENT MLP…":"ENTRAÎNER LE RÉSEAU NEURONAL"}</button><><div className="ml-status-row"><b>{neuralResearch?(neuralResearch.approvedForResearch?"ACCEPTÉ POUR RECHERCHE":"NON APPROUVÉ") : "APERÇU · NON ENTRAÎNÉ"}</b><span>{neuralResearch?`${neuralResearch.trainSamples} train · ${neuralResearch.validationSamples} validation · ${neuralResearch.testSamples} test final · ${neuralResearch.epochsTrained} epochs`:"Architecture visible en permanence · lancez l’entraînement pour obtenir les poids réels"}</span></div>{neuralResearch&&<><div className="backtest-grid"><div><small>Brier MLP</small><b>{neuralResearch.brierScore===null?"—":neuralResearch.brierScore.toFixed(4)}</b></div><div><small>Baseline</small><b>{neuralResearch.baselineBrierScore===null?"—":neuralResearch.baselineBrierScore.toFixed(4)}</b></div><div><small>Précision directionnelle</small><b>{neuralResearch.accuracyPercent===null?"—":neuralResearch.accuracyPercent.toFixed(1)+"%"}</b></div><div><small>Gain Brier</small><b>{neuralResearch.relativeBrierImprovementPercent===null?"—":neuralResearch.relativeBrierImprovementPercent.toFixed(2)+"%"}</b></div></div></>}<NeuralNetworkInspector result={neuralDisplayResult} trained={Boolean(neuralResearch?.layerParameters&&neuralResearch?.layerActivations)} /><p className="quant-small-note">{neuralResearch?"Activations de la dernière bougie clôturée. L’inspecteur expose les poids, biais et contributions réellement appris pour chaque neurone. Le modèle reste isolé du moteur de signaux.":"Aperçu structurel uniquement : les poids affichés sont initialisés à zéro et ne représentent pas un apprentissage. Entraînez le modèle pour afficher ses paramètres et activations réels."}</p>{neuralResearch&&<details className="backtest-limitations"><summary>Limites du réseau ({neuralResearch.limitations.length})</summary>{neuralResearch.limitations.map((item,i)=><p key={i}>{item}</p>)}</details>}</>}</section>
        <section className="quant-card"><div className="quant-card-heading"><div><h3>UNIVERSE SCANNER · ALL DERIV MARKETS</h3><small>Tous les instruments actifs · M1, M5 et M15 · 1 000 bougies par marché et unité de temps</small></div><span className="architecture-tag">MULTI-MARKET</span></div><div className="backtest-grid"><div><small>Marchés catalogue</small><b>{markets.length}</b></div><div><small>Analysés</small><b>{universeProgress.completed}/{universeProgress.total}</b></div><div><small>Stratégies validées</small><b>{universeApproved}</b></div><div><small>Échecs / données manquantes</small><b>{universeProgress.failed}</b></div></div><div className="quant-progress"><i style={{width:(universeProgress.total?Math.min(100,universeProgress.completed/universeProgress.total*100):0)+"%"}}/></div><div className="quant-card-heading"><small>{universeLastCompletedAt?"Dernier scan terminé : "+new Date(universeLastCompletedAt).toLocaleTimeString("fr-FR"):"Premier scan en cours"} · actualisation automatique toutes les 30 minutes après achèvement</small><button className="quant-secondary" onClick={()=>setUniverseVersion(v=>v+1)} disabled={universeProgress.total>0&&universeProgress.completed<universeProgress.total}>RELANCER LE SCAN COMPLET</button></div>{universeRanked.length?<div className="strategy-breakdown"><h4>CLASSEMENT GLOBAL DES MARCHÉS</h4>{universeRanked.map(item=><div key={item.symbol}><b>{item.name} · M{item.timeframe/60}</b><span>{item.category} · {item.result.status==="COMPLETED"?item.result.candidatesEvaluated+" variantes":"Données insuffisantes"}</span><span>{item.result.selected?.holdout.expectancyR===null||item.result.selected?.holdout.expectancyR===undefined?"—":item.result.selected.holdout.expectancyR.toFixed(3)+" R"}</span><strong>{item.result.selected?"VALIDÉE":"NON VALIDÉE"}</strong></div>)}</div>:<div className="quant-empty">En attente du scan des historiques. Les instruments sont traités un par un pour limiter la pression sur le flux Deriv.</div>}<p className="quant-small-note">Le scan couvre les instruments actifs retournés par le catalogue public Deriv (selon les droits et disponibilités du flux). Les marchés sans historique exploitable ou suspendus ne sont pas considérés comme validés. Les résultats restent indépendants pour chaque marché et chacune des trois unités de temps M1, M5 et M15.</p></section>
        <section className="quant-card"><div className="quant-card-heading"><div><h3>AUTONOMOUS STRATEGY DISCOVERY</h3><small>Exploration de 30 variantes · sélection chronologique · validation indépendante · stress des coûts</small></div><span className="architecture-tag">AUTONOMOUS RESEARCH</span></div><p className="quant-small-note">L'agent explore des familles EMA, RSI et breakout, compare leurs paramètres sans consulter le test final, puis soumet le meilleur candidat à un holdout intact et à un stress de coûts. Aucun résultat ne devient un signal ou un ordre.</p><button className="quant-secondary quant-run-backtest" onClick={runStrategyDiscovery} disabled={discoveryBusy||closedCandles.length<400}>{discoveryBusy?"EXPLORATION AUTONOME…":"DÉCOUVRIR ET VALIDER DES STRATÉGIES"}</button>{strategyDiscovery&&<><div className="ml-status-row"><b>{strategyDiscovery.selected?"STRATÉGIE VALIDÉE POUR RECHERCHE":"AUCUNE STRATÉGIE VALIDÉE"}</b><span>{strategyDiscovery.candidatesEvaluated} variantes explorées · {strategyDiscovery.candidatesSurvivingValidation} après validation · {strategyDiscovery.candlesUsed} bougies</span></div><div className="backtest-grid"><div><small>Découverte</small><b>{strategyDiscovery.split.discoveryCandles}</b></div><div><small>Validation</small><b>{strategyDiscovery.split.validationCandles}</b></div><div><small>Test final intact</small><b>{strategyDiscovery.split.holdoutCandles}</b></div><div><small>Coût stressé</small><b>{strategyDiscovery.stressedCostR.toFixed(3)} R</b></div></div>{strategyDiscovery.leaderboard.length>0?<div className="strategy-breakdown"><h4>CLASSEMENT DES STRATÉGIES</h4>{strategyDiscovery.leaderboard.map(item=><div key={item.id}><b>{item.family} · {item.id}</b><span>{item.validation.trades} trades val.</span><span>{item.holdout.expectancyR===null?"—":item.holdout.expectancyR.toFixed(3)+" R/test"}</span><strong>{item.approved?"VALIDÉE":"REJETÉE"}</strong></div>)}</div>:<div className="quant-empty">Aucune variante n'a franchi les seuils discovery + validation. L'agent refuse de sélectionner une stratégie fragile.</div>}{strategyDiscovery.selected&&<div className="risk-summary"><div><small>Espérance holdout</small><b>{strategyDiscovery.selected.holdout.expectancyR?.toFixed(3)} R</b></div><div><small>Profit factor holdout</small><b>{strategyDiscovery.selected.holdout.profitFactor?.toFixed(2)??"—"}</b></div><div><small>Résultat stressé</small><b>{strategyDiscovery.selected.stressedHoldout.netR.toFixed(2)} R</b></div></div>}<details className="backtest-limitations"><summary>Protocole et limites ({strategyDiscovery.limitations.length})</summary>{strategyDiscovery.limitations.map((item,i)=><p key={i}>{item}</p>)}</details></>}</section>
        <section className="quant-card"><div className="quant-card-heading"><div><h3>QUANT ML RESEARCH ENGINE</h3><small>Régression logistique · variables OHLC · séparation chronologique 60/20/20</small></div><span className="architecture-tag">OUT-OF-SAMPLE</span></div><button className="quant-secondary quant-run-backtest" onClick={runMlResearch} disabled={mlBusy||closedCandles.length<250}>{mlBusy?"ENTRAÎNEMENT…":"ENTRAÎNER ET ÉVALUER LE MODÈLE"}</button>{mlResearch&&<><div className="ml-status-row"><b>{mlResearch.approvedForResearch?"ACCEPTÉ POUR RECHERCHE":"NON APPROUVÉ"}</b><span>{mlResearch.trainSamples} train · {mlResearch.tuningSamples} calibration · {mlResearch.testSamples} test final</span></div><div className="backtest-grid"><div><small>Brier modèle</small><b>{mlResearch.brierScore===null?"—":mlResearch.brierScore.toFixed(4)}</b></div><div><small>Baseline</small><b>{mlResearch.baselineBrierScore===null?"—":mlResearch.baselineBrierScore.toFixed(4)}</b></div><div><small>Précision directionnelle</small><b>{mlResearch.accuracyPercent===null?"—":mlResearch.accuracyPercent.toFixed(1)+"%"}</b></div><div><small>Gain Brier relatif</small><b>{mlResearch.relativeBrierImprovementPercent===null?"—":mlResearch.relativeBrierImprovementPercent.toFixed(2)+"%"}</b></div></div><p className="quant-small-note">Variables : {mlResearch.featureNames.join(" · ")}. Le modèle n'influence aucun candidat et ne passe aucun ordre. L'approbation signifie uniquement que le Brier final dépasse la baseline d'au moins 2 %.</p><details className="backtest-limitations"><summary>Limites du modèle ({mlResearch.limitations.length})</summary>{mlResearch.limitations.map((item,i)=><p key={i}>{item}</p>)}</details></>}</section>
        <section className="quant-card"><div className="quant-card-heading"><div><h3>WALK-FORWARD BACKTEST LAB</h3><small>5 fenêtres chronologiques · historique croissant · règles fixes · sans optimisation</small></div><span className="architecture-tag">OOS RESEARCH</span></div><div className="risk-input-grid backtest-cost-inputs"><label>Spread aller-retour (R)<input type="number" min="0" step="0.01" value={spreadCostR} onChange={event=>setSpreadCostR(Number(event.target.value))}/></label><label>Glissement / côté (R)<input type="number" min="0" step="0.01" value={slippageCostRPerSide} onChange={event=>setSlippageCostRPerSide(Number(event.target.value))}/></label><label>Commission / côté (R)<input type="number" min="0" step="0.01" value={commissionCostRPerSide} onChange={event=>setCommissionCostRPerSide(Number(event.target.value))}/></label></div><button className="quant-secondary quant-run-backtest" onClick={runBacktest} disabled={backtestBusy||closedCandles.length<150}>{backtestBusy?"CALCUL…":"LANCER LE BACKTEST WALK-FORWARD"}</button>{backtest&&<><div className="backtest-grid"><div><small>Trades décidés</small><b>{backtest.metrics.decided}</b></div><div><small>Win rate</small><b>{backtest.metrics.winRatePercent===null?"—":backtest.metrics.winRatePercent.toFixed(1)+"%"}</b></div><div><small>Profit factor</small><b>{backtest.metrics.profitFactor===null?"—":backtest.metrics.profitFactor.toFixed(2)}</b></div><div><small>Expectancy</small><b>{backtest.metrics.expectancyR===null?"—":backtest.metrics.expectancyR.toFixed(3)+" R"}</b></div><div><small>Net résultat</small><b>{backtest.metrics.netR.toFixed(2)} R</b></div><div><small>Drawdown max.</small><b>{backtest.metrics.maxDrawdownR.toFixed(2)} R</b></div></div><div className="backtest-folds">{backtest.folds.map(f=><div key={f.index}><b>Fold {f.index}</b><span>{f.metrics.decided} trades</span><span>{f.metrics.winRatePercent===null?"—":f.metrics.winRatePercent.toFixed(1)+"%"}</span><span>{f.metrics.netR.toFixed(2)} R</span></div>)}</div><div className="strategy-breakdown"><h4>PERFORMANCE PAR STRATÉGIE</h4>{Object.entries(backtest.byStrategy).map(([id,metrics])=><div key={id}><b>{id}</b><span>{metrics.decided} trades</span><span>{metrics.winRatePercent===null?"—":metrics.winRatePercent.toFixed(1)+"%"}</span><span>{metrics.expectancyR===null?"—":metrics.expectancyR.toFixed(2)+" R"}</span><strong>{metrics.netR.toFixed(2)} R</strong></div>)}</div><p className="quant-small-note">Intervalle Wilson 95 % : {backtest.metrics.winRateCi95Low===null?"non calculable":backtest.metrics.winRateCi95Low.toFixed(1)+"–"+backtest.metrics.winRateCi95High?.toFixed(1)+"%"}. Coûts configurés : spread {backtest.costModel.spreadR.toFixed(3)} R, glissement {backtest.costModel.slippageRPerSide.toFixed(3)} R par côté, commission {backtest.costModel.commissionRPerSide.toFixed(3)} R par côté. Les valeurs doivent être calibrées sur le contrat Deriv utilisé ; ce résultat reste exploratoire.</p><details className="backtest-limitations"><summary>Limites méthodologiques ({backtest.limitations.length})</summary>{backtest.limitations.map((item,i)=><p key={i}>{item}</p>)}</details></>}</section>
        <section className="quant-card"><div className="quant-card-heading"><div><h3>PAPER TRADING · HISTORICAL REPLAY</h3><small>Rejoue les candidats sur les bougies clôturées du marché sélectionné</small></div><span className="architecture-tag">NO LIVE ORDERS</span></div><button className="quant-secondary quant-run-backtest" onClick={runPaperReplay} disabled={paperBusy||riskCandidates.length===0||closedCandles.length<2}>{paperBusy?"REPLAY EN COURS…":"LANCER LE PAPER REPLAY"}</button>{paperReplay&&<><div className="backtest-grid"><div><small>Trades clôturés</small><b>{paperReplay.metrics.decided}</b></div><div><small>Win rate</small><b>{paperReplay.metrics.winRatePercent===null?"—":paperReplay.metrics.winRatePercent.toFixed(1)+"%"}</b></div><div><small>Résultat net</small><b>{paperReplay.metrics.netR.toFixed(2)} R</b></div><div><small>Drawdown max.</small><b>{paperReplay.metrics.maxDrawdownR.toFixed(2)} R</b></div><div><small>Expectancy</small><b>{paperReplay.metrics.expectancyR===null?"—":paperReplay.metrics.expectancyR.toFixed(3)+" R"}</b></div><div><small>Positions en attente</small><b>{paperReplay.pending.length}</b></div></div>{paperReplay.trades.length>0&&<div className="strategy-breakdown"><h4>JOURNAL DES TRADES SIMULÉS</h4>{paperReplay.trades.map((trade,i)=><div key={trade.candidateId+"-"+i}><b>{trade.symbol} · {trade.direction}</b><span>{trade.exitReason==="TAKE_PROFIT"?"TP":trade.exitReason==="STOP_LOSS"?"SL":trade.exitReason}</span><span>{trade.grossR.toFixed(2)} R brut</span><strong>{trade.netR.toFixed(2)} R net</strong></div>)}</div>}<p className="quant-small-note">Coût total appliqué : {paperReplay.metrics.costsR.toFixed(3)} R. Les positions non clôturées restent en attente et ne sont pas comptées comme gains/pertes. Un replay OHLC ne connaît pas le chemin intrabougie ; stop prioritaire si stop et objectif sont touchés ensemble.</p><details className="backtest-limitations"><summary>Limites du Paper Trading ({paperReplay.limitations.length})</summary>{paperReplay.limitations.map((item,i)=><p key={i}>{item}</p>)}</details></>}</section>
        <section className="quant-card"><div className="quant-card-heading"><div><h3>PORTFOLIO RISK BUDGET</h3><small>Simulation du risque théorique agrégé · aucun calcul de taille de contrat</small></div><span className="architecture-tag">RISK CONTROL</span></div><div className="risk-input-grid"><label>Capital de référence<input type="number" min="1" step="100" value={accountEquity} onChange={event=>setAccountEquity(Number(event.target.value))}/></label><label>Risque souhaité / candidat (%)<input type="number" min="0.01" max="5" step="0.05" value={tradeRiskPercent} onChange={event=>setTradeRiskPercent(Number(event.target.value))}/></label><label>Plafond de risque total (%)<input type="number" min="0.01" max="20" step="0.1" value={maxPortfolioRiskPercent} onChange={event=>setMaxPortfolioRiskPercent(Number(event.target.value))}/></label></div><div className="risk-summary"><div><small>Risque agrégé théorique</small><b>{portfolioRisk.totalRiskBudget.toLocaleString("fr-FR",{maximumFractionDigits:2})}</b></div><div><small>Exposition / capital</small><b>{portfolioRisk.totalRiskPercent.toFixed(2)} %</b></div><div><small>Candidats retenus</small><b>{portfolioRisk.allocations.length}</b></div></div>{portfolioRisk.allocations.length>0?<div className="risk-allocation-list">{portfolioRisk.allocations.map(item=><div key={item.candidateId}><b>{item.symbol}</b><span>{item.direction}</span><strong>{item.riskBudget.toLocaleString("fr-FR",{maximumFractionDigits:2})} · {item.riskPercent.toFixed(2)} %</strong></div>)}</div>:<div className="quant-empty">Aucun candidat valide à budgéter. Lance d'abord une analyse.</div>}<details className="backtest-limitations"><summary>Limites du budget de risque ({portfolioRisk.limitations.length})</summary>{portfolioRisk.limitations.map((item,i)=><p key={i}>{item}</p>)}</details></section>
        <section className="quant-card"><div className="quant-card-heading"><div><h3>STRATEGY SIGNALS & MODEL OUTPUTS</h3><small>Sorties du moteur actuel · aucun score inventé</small></div><span className="architecture-tag">CANDIDATES ONLY</span></div>{evaluations.length?evaluations.map(e=><div className="quant-signal" key={e.strategyId}><div><b>{e.label}</b><small>{e.candidate?e.candidate.direction+" · Entrée "+fmt(e.candidate.entry):e.reason}</small></div><span className={e.candidate?"positive":"muted-status"}>{e.candidate?"CANDIDAT":"AUCUN SETUP"}</span></div>):<div className="quant-empty">Aucune analyse exécutée. Sélectionner un marché puis lancer l'analyse.</div>}</section>
        <p className="quant-notice">{notice}</p>
      </section>
    </div>
    <footer className="quant-footer">KRONOS QUANT-AI · TERMINAL DE RECHERCHE · DONNÉES PUBLIQUES DERIV · PAS D'EXÉCUTION D'ORDRES</footer>
  </main>;
}
