import Link from "next/link";
export default async function MarketWorkspace({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await params;
  const decoded = decodeURIComponent(symbol);
  return <div>
    <div className="workspace-page-heading"><div><span className="workspace-eyebrow">POSTE DE MARCHÉ</span><h1>{decoded}</h1>
      <p>Fiche de marché préparée pour le nouveau poste d'analyse multi-unités.</p></div>
      <span className="workspace-heading-meta">Flux graphique en cours de migration</span>
    </div>
    <div className="workspace-alert">Le nouveau graphique et le flux live ne sont pas encore raccordés à cette fiche. Aucun prix fictif n'est affiché.</div>
    <div className="workspace-section-list">
      <section className="workspace-section-item"><h3>Graphique multi-unités</h3><p>Chandeliers M1, M15, H1, H4 et D1 avec overlays distincts pour niveaux du moteur et dessins utilisateur.</p></section>
      <section className="workspace-section-item"><h3>Analyse multi-stratégies</h3><p>Déclenchements, raisons de rejet, conditions d'invalidation et versions des règles.</p></section>
    </div>
    <div style={{ marginTop: 18 }}><Link href="/workspace/markets" className="workspace-pill">Retour aux marchés</Link></div>
  </div>;
}
