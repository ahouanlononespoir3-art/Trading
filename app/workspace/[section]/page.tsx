import Link from "next/link";
import { notFound } from "next/navigation";
import { CandidateTable } from "../_components/candidate-table";
import { MarketCatalogue } from "../_components/market-catalogue";
import { formatUtc, loadWorkspaceSnapshot } from "../_lib/data";
import { STRATEGY_REGISTRY } from "../../../src/domain/strategy/registry";

export const dynamic = "force-dynamic";

const pages: Record<string, { title: string; description: string; status: string; items: { title: string; description: string }[] }> = {
  markets: {
    title: "Marchés", description: "Catalogue des instruments Deriv et accès rapide au poste d'analyse.",
    status: "Migration du catalogue live en cours",
    items: [
      { title: "Catalogue dynamique", description: "Le sélecteur sera alimenté directement par active_symbols, sans liste codée en dur." },
      { title: "Favoris et familles", description: "Recherche par symbole, nom, famille et disponibilité du marché." },
      { title: "Fraîcheur et historique", description: "Chaque instrument indiquera le dernier tick et la profondeur par unité de temps." },
    ],
  },
  laboratory: {
    title: "Laboratoire", description: "Expériences historiques, walk-forward et validation indépendante.",
    status: "Moteur de recherche à migrer",
    items: [
      { title: "Expériences reproductibles", description: "Chaque run conservera les paramètres, la version du moteur et l'empreinte des données." },
      { title: "Coûts et exécution", description: "Spread, glissement, commissions, gaps et ambiguïtés seront explicitement modélisés." },
      { title: "Validation hors échantillon", description: "Les résultats seront séparés par fenêtres et suivis prospectivement." },
    ],
  },
  portfolio: {
    title: "Portefeuille", description: "Simulation d'expositions simultanées, sans passage d'ordre.",
    status: "Simulation de portefeuille à intégrer",
    items: [
      { title: "Limites d'exposition", description: "Une position active par indice et limite globale configurable." },
      { title: "Risque agrégé", description: "Risque par position, risque total et groupes de marchés corrélés." },
      { title: "Capital théorique", description: "Aucune courbe de capital ne sera affichée sans hypothèses explicites de taille et de risque." },
    ],
  },
  journal: {
    title: "Journal", description: "Historique durable des candidats, suivis, invalidations et résultats.",
    status: "Journal serveur à migrer",
    items: [
      { title: "Historique traçable", description: "Les événements seront conservés avec horodatages et versions de stratégie." },
      { title: "Annotations personnelles", description: "Notes privées protégées par authentification et RLS." },
      { title: "Résultats non résolus", description: "Les résultats ambigus ou sans couverture resteront non résolus, jamais devinés." },
    ],
  },
  settings: {
    title: "Paramètres", description: "Préférences d'affichage, marchés favoris et hypothèses de recherche.",
    status: "Paramètres à migrer",
    items: [
      { title: "Préférences", description: "Fuseau horaire, densité d'affichage et unités de temps visibles." },
      { title: "Marchés favoris", description: "Liste personnalisée indépendante du catalogue Deriv complet." },
      { title: "Hypothèses de risque", description: "Coûts et limites de portefeuille paper, sans accès aux ordres." },
    ],
  },
};

export default async function WorkspaceSection({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (section === "markets") {
    return <div>
      <div className="workspace-page-heading"><div><span className="workspace-eyebrow">UNIVERS DERIV</span><h1>Marchés</h1>
        <p>Catalogue réel des indices synthétiques disponibles. Recherche, familles et favoris.</p></div>
        <span className="workspace-heading-meta">Catalogue officiel · lecture seule</span>
      </div>
      <MarketCatalogue />
    </div>;
  }

  if (section === "signals") {
    const snapshot = await loadWorkspaceSnapshot();
    return <div>
      <div className="workspace-page-heading"><div><span className="workspace-eyebrow">SUIVI</span><h1>Signaux</h1>
        <p>Candidats publiés par le scan serveur. Aucun candidat ne constitue un ordre ni une promesse de résultat.</p></div>
        <span className="workspace-heading-meta">{snapshot.connection === "CONNECTED" ? "Serveur connecté" : "Serveur indisponible"}</span>
      </div>
      {snapshot.error && <div className="workspace-alert">{snapshot.error}</div>}
      <section className="workspace-panel"><div className="workspace-panel-header"><div><h2>Derniers candidats</h2><p>Réponse du dernier scan disponible</p></div><span className="workspace-pill workspace-pill-neutral">{snapshot.candidates.length} lignes</span></div>
        <CandidateTable candidates={snapshot.candidates} />
      </section>
    </div>;
  }

  if (section === "strategies") {
    return <div>
      <div className="workspace-page-heading"><div><span className="workspace-eyebrow">MOTEUR D'ANALYSE</span><h1>Stratégies</h1>
        <p>Registre des détecteurs réellement présents dans le code. Leur statut de recherche ne signifie pas qu'ils sont rentables.</p></div>
        <span className="workspace-heading-meta">Versions descriptives v0.1.0</span>
      </div>
      <div className="workspace-strategy-grid">
        {STRATEGY_REGISTRY.map(strategy => <article className="workspace-strategy-card" key={strategy.id}>
          <div className="workspace-panel-header" style={{ padding: "0 0 12px", border: 0 }}><h3>{strategy.name}</h3><span className="workspace-pill workspace-pill-neutral">RECHERCHE</span></div>
          <p>{strategy.summary}</p>
          <div className="workspace-strategy-meta"><span>{strategy.id}</span><span>{strategy.version}</span></div>
          <div className="workspace-strategy-meta" style={{ marginTop: 9 }}><span>Preuve : partielle</span><span>{strategy.minimumClosedCandles} bougies min.</span></div>
          <p style={{ marginTop: 12, marginBottom: 0 }}>{strategy.limitations[0]}</p>
        </article>)}
      </div>
    </div>;
  }

  if (section === "data") {
    const snapshot = await loadWorkspaceSnapshot();
    const scan = snapshot.scan;
    return <div>
      <div className="workspace-page-heading"><div><span className="workspace-eyebrow">OBSERVABILITÉ</span><h1>Données</h1>
        <p>État du pipeline de données et de la dernière exécution serveur connue.</p></div>
        <span className="workspace-heading-meta">{snapshot.connection === "CONNECTED" ? "Supabase connecté" : "Supabase indisponible"}</span>
      </div>
      {snapshot.error && <div className="workspace-alert">{snapshot.error}</div>}
      <section className="workspace-panel"><div className="workspace-panel-header"><div><h2>Dernier scan</h2><p>{formatUtc(scan?.started_at)}</p></div><span className="workspace-pill workspace-pill-neutral">{scan?.status?.toUpperCase() ?? "INCONNU"}</span></div>
        <div className="workspace-panel-body"><div className="workspace-health-list">
          <div className="workspace-health-row"><span>Marchés scannés</span><strong>{scan?.markets_scanned ?? "—"} / {scan?.markets_total ?? "—"}</strong></div>
          <div className="workspace-health-row"><span>Évaluations</span><strong>{scan?.tasks_total ?? "—"}</strong></div>
          <div className="workspace-health-row"><span>Tâches échouées</span><strong>{scan?.tasks_failed ?? "—"}</strong></div>
          <div className="workspace-health-row"><span>Candidats sauvegardés</span><strong>{scan?.candidates_saved ?? "—"}</strong></div>
          <div className="workspace-health-row"><span>Terminé à</span><strong>{formatUtc(scan?.completed_at)}</strong></div>
        </div></div>
      </section>
      <div className="workspace-section-list" style={{ marginTop: 14 }}>
        <section className="workspace-section-item"><h3>Prochaine étape</h3><p>Ajouter la qualité par symbole et unité : trous, doublons, bougies ouvertes, âge du dernier tick et profondeur historique réelle.</p></section>
      </div>
    </div>;
  }

  const page = pages[section];
  if (!page) notFound();
  return <div>
    <div className="workspace-page-heading"><div><span className="workspace-eyebrow">MODULE</span><h1>{page.title}</h1><p>{page.description}</p></div><span className="workspace-heading-meta">{page.status}</span></div>
    <div className="workspace-alert">{page.status}. Cette section n'est pas encore branchée au nouveau modèle de données ; l'ancienne version reste accessible depuis l'accueil du site.</div>
    <div className="workspace-section-list">{page.items.map(item => <section className="workspace-section-item" key={item.title}><h3>{item.title}</h3><p>{item.description}</p></section>)}</div>
    <div style={{ marginTop: 18 }}><Link href="/workspace" className="workspace-pill">Retour à la vue d'ensemble</Link></div>
  </div>;
}
