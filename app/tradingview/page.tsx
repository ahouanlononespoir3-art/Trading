"use client";
import { useMemo, useState } from "react";
import "./tradingview.css";

const frames = [
  { label: "1 min", value: "1" }, { label: "5 min", value: "5" },
  { label: "15 min", value: "15" }, { label: "30 min", value: "30" },
  { label: "1 h", value: "60" }, { label: "2 h", value: "120" },
  { label: "4 h", value: "240" }, { label: "1 jour", value: "D" },
  { label: "1 sem.", value: "W" }, { label: "1 mois", value: "M" },
];

export default function TradingViewWorkspace() {
  const [frame, setFrame] = useState("15");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [fullscreen, setFullscreen] = useState(false);
  // TradingView's own symbol search is intentionally enabled. The workspace
  // must not restrict the user to Deriv's synthetic-index catalogue.
  const src = useMemo(() => "https://s.tradingview.com/widgetembed/?" +
    new URLSearchParams({
      symbol: "NASDAQ:AAPL",
      interval: frame,
      theme,
      style: "1",
      locale: "fr",
      toolbar_bg: theme === "dark" ? "#101923" : "#f1f5f9",
      enable_publishing: "false",
      hide_top_toolbar: "false",
      hide_side_toolbar: "false",
      allow_symbol_change: "true",
      save_image: "true",
      calendar: "true",
      details: "true",
      hotlist: "true",
      studies: "[]",
      withdateranges: "true",
      show_popup_button: "true",
    }).toString(), [frame, theme]);
  return <main className={`tv-workspace ${fullscreen ? "tv-fullscreen" : ""}`}>
    <header className="tv-heading">
      <div><span>ESPACE 01 · TERMINAL DE MARCHÉS</span><h1>TradingView</h1>
        <p>Accès à la recherche native TradingView : actions, indices, devises, matières premières, obligations, ETF, contrats à terme et crypto-actifs, selon les marchés et données proposés par TradingView.</p>
      </div>
      <span className="tv-readonly">GRAPHIQUES TRADINGVIEW</span>
    </header>
    <section className="tv-controls">
      <div className="tv-frames"><span>UNITÉ DE TEMPS</span>{frames.map(f =>
        <button key={f.value} className={frame === f.value ? "chosen" : ""} onClick={() => setFrame(f.value)}>{f.label}</button>
      )}</div>
      <button className="tv-theme" onClick={() => setTheme(t => t === "dark" ? "light" : "dark")}>Thème {theme === "dark" ? "clair" : "sombre"}</button>
      <button className="tv-theme" onClick={() => setFullscreen(v => !v)}>{fullscreen ? "Quitter plein écran" : "Agrandir le graphique"}</button>
    </section>
    <section className="tv-chart">
      <div className="tv-chart-title"><b>Explorateur de marchés TradingView</b><span>Utilise la recherche du graphique pour choisir un symbole sur toutes les places disponibles.</span></div>
      <iframe title="Terminal TradingView avec recherche de tous les marchés" src={src} allow="clipboard-write; fullscreen" allowFullScreen loading="eager" />
    </section>
    <p className="tv-note">Important : les instruments visibles et les cotations dépendent de la couverture, des droits de données et des abonnements TradingView. Cet espace utilise le graphique officiel intégré ; ce n’est pas une copie complète du site TradingView et il ne donne pas automatiquement accès aux fonctions réservées à un compte TradingView. Il est indépendant des moteurs DERIV et QUANT 1.</p>
  </main>;
}
