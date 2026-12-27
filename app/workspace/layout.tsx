import Link from "next/link";
import type { ReactNode } from "react";
import "./workspace.css";

const navigation = [
  { href: "/workspace", label: "Vue d'ensemble", short: "Accueil", mark: "OV" },
  { href: "/workspace/markets", label: "Marchés", short: "Marchés", mark: "MK" },
  { href: "/workspace/signals", label: "Signaux", short: "Signaux", mark: "SG" },
  { href: "/workspace/strategies", label: "Stratégies", short: "Stratégies", mark: "ST" },
  { href: "/workspace/laboratory", label: "Laboratoire", short: "Labo", mark: "LB" },
  { href: "/workspace/portfolio", label: "Portefeuille", short: "Portefeuille", mark: "PF" },
  { href: "/workspace/journal", label: "Journal", short: "Journal", mark: "JR" },
  { href: "/workspace/data", label: "Données", short: "Données", mark: "DT" },
];

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <div className="workspace-root">
    <aside className="workspace-sidebar">
      <Link href="/workspace" className="workspace-brand">
        <span className="workspace-brand-mark">D</span>
        <span><strong>DERIV</strong><small>INTELLIGENCE</small></span>
      </Link>
      <div className="workspace-sidebar-label">ESPACE DE RECHERCHE</div>
      <nav className="workspace-nav" aria-label="Navigation principale">
        {navigation.map(item => <Link key={item.href} href={item.href} className="workspace-nav-link">
          <span className="workspace-nav-mark">{item.mark}</span><span>{item.label}</span>
        </Link>)}
      </nav>
      <div className="workspace-sidebar-bottom">
        <Link href="/workspace/settings" className="workspace-nav-link">
          <span className="workspace-nav-mark">⚙</span><span>Paramètres</span>
        </Link>
        <div className="workspace-readonly"><span className="workspace-status-dot" /> Analyse uniquement</div>
      </div>
    </aside>
    <div className="workspace-main">
      <header className="workspace-topbar">
        <div><span className="workspace-kicker">DERIV INTELLIGENCE / WORKSPACE</span><strong>Terminal de recherche</strong></div>
        <div className="workspace-topbar-status"><span className="workspace-readonly-tag">LECTURE SEULE</span><span className="workspace-preview-tag">APERÇU DE REFONTE</span></div>
      </header>
      <main className="workspace-content">{children}</main>
      <nav className="workspace-mobile-nav" aria-label="Navigation mobile">
        {navigation.slice(0, 4).map(item => <Link key={item.href} href={item.href}><span>{item.mark}</span><small>{item.short}</small></Link>)}
        <Link href="/workspace/settings"><span>•••</span><small>Plus</small></Link>
      </nav>
    </div>
  </div>;
}
