"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export default function WorkspaceSwitcher() {
  const pathname = usePathname();
  const quant = pathname.startsWith("/quant");
  const chart = pathname.startsWith("/tradingview");
  return <div className="workspace-switcher" aria-label="Espaces de travail">
    <div className="workspace-switcher-inner">
      <Link href="/" className="workspace-switcher-brand">DERIV INTELLIGENCE · KRONOS QUANT-AI</Link>
      <Link href="/tradingview" className={chart ? "workspace-link active chart-active" : "workspace-link"}><span className="workspace-dot chart-dot" />TradingView</Link>
      <Link href="/" className={!quant && !chart ? "workspace-link active" : "workspace-link"}><span className="workspace-dot base-dot" />DERIV</Link>
      <Link href="/quant" className={quant ? "workspace-link active quant-active" : "workspace-link"}><span className="workspace-dot quant-dot" />QUANT 1</Link>
      <span className="workspace-separation">3 espaces · moteurs indépendants · aucun ordre réel</span>
    </div>
  </div>;
}