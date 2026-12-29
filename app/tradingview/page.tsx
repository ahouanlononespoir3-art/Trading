"use client";

import "./tradingview.css";

export default function TradingViewWorkspace() {
  const params = new URLSearchParams({
    symbol: "NASDAQ:AAPL",
    interval: "15",
    theme: "dark",
    style: "1",
    locale: "fr",
    toolbar_bg: "#0b1220",
    enable_publishing: "false",
    hide_top_toolbar: "false",
    hide_side_toolbar: "false",
    allow_symbol_change: "true",
    save_image: "false",
    calendar: "false",
    details: "false",
    hotlist: "false",
    studies: "[]",
    withdateranges: "true",
    hide_volume: "false",
  });

  return (
    <main className="tv-native-only" aria-label="TradingView">
      <iframe
        title="TradingView — graphique officiel interactif"
        src={`https://s.tradingview.com/widgetembed/?${params.toString()}`}
        allow="clipboard-write; fullscreen"
        allowFullScreen
        loading="eager"
        referrerPolicy="origin"
      />
    </main>
  );
}
