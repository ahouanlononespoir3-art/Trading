"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export default function WorkspaceSwitcher() {
  const pathname = usePathname();
  const quant = pathname.startsWith("/quant");
  return <div className="workspace-switcher" aria-label="Espaces de travail">
    <div className="workspace-switcher-inner">
      <span className="workspace-switcher-brand">DERIV INTELLIGENCE</span>
      <Link href="/" className={!quant ? "workspace-link active" : "workspace-link"}><span className="workspace-dot base-dot" />Projet de base</Link>
      <Link href="/quant" className={quant ? "workspace-link active quant-active" : "workspace-link"}><span className="workspace-dot quant-dot" />Quant Terminal <span className="workspace-new">NOUVEAU</span></Link>
      <span className="workspace-separation">Espaces indépendants · flux marché partagé uniquement</span>
    </div>
  </div>;
}
