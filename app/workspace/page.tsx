import Link from "next/link";
import { CandidateTable } from "./_components/candidate-table";
import { formatUtc, loadWorkspaceSnapshot } from "./_lib/data";

export const dynamic = "force-dynamic";

function Metric({ label, value, note, tone }: { label: string; value: string; note: string; tone?: "good" | "warn" }) {
  return <section className="workspace-card">
    <span className="workspace-card-label">{label}</span>
    <strong className={`workspace-card-value ${tone === "good" ? "workspace-value-good" : tone === "warn" ? "workspace-value-warn" : ""}`}>{value}</strong>
    <span className="workspace-card-note">{note}</span>
  </section>;
}

export default async function WorkspaceHome() {
  const snapshot = await loadWorkspaceSnapshot();
  const scan = snapshot.scan;
  const markets = scan?.markets_scanned ?? 0;
  const totalMarkets = scan?.markets_total ?? 0;
  const failures = scan?.tasks_failed ?? 0;
  const scanState = scan?.status?.toUpperCase() ?? "INDISPONIBLE";
  const scanOk = scanState === "COMPLETED" && failures === 0;

  return <div>
    <div className="workspace-page-heading">
      <div><span className="workspace-eyebrow">CENTRE DE CONTRÔLE</span><h1>Vue d'ensemble</h1>
        <p>État des flux, scans et candidats de recherche. Les résultats affichés restent des observations non validées.</p>
      </div>
      <span className="workspace-heading-meta">Données serveur · actualisation à chaque chargement</span>
    </div>

    {snapshot.connection !== "CONNECTED" && <div className="workspace-alert">
      {snapshot.error ?? "Le serveur de données n'est pas disponible."} Les données absentes ne sont pas remplacées par des valeurs fictives.
    </div>}

    <div className="workspace-grid">
      <Metric label="CONNEXION SUPABASE" value={snapshot.connection === "CONNECTED" ? "Connecté" : "Indisponible"} note="Lecture publique en lecture seule" tone={snapshot.connection === "CONNECTED" ? "good" : "warn"} />
      <Metric label="DERNIER SCAN" value={scanState} note={scan?.started_at ? formatUtc(scan.started_at) : "Aucune exécution disponible"} tone={scanOk ? "good" : "warn"} />
      <Metric label="MARCHÉS TRAITÉS" value={scan ? `${markets}/${totalMarkets}` : "—"} note="Marchés du dernier scan" />
      <Metric label="CANDIDATS ENREGISTRÉS" value={scan ? String(scan.candidates_saved ?? 0) : "—"} note="Candidats de recherche, pas des ordres" />
    </div>

    <div className="workspace-columns">
      <section className="workspace-panel">
        <div className="workspace-panel-header">
          <div><h2>Candidats récents</h2><p>Résultats du dernier scan serveur</p></div>
          <Link href="/workspace/signals" className="workspace-pill">Voir les signaux</Link>
        </div>
        <CandidateTable candidates={snapshot.candidates} />
      </section>

      <section className="workspace-panel">
        <div className="workspace-panel-header"><div><h2>Santé du scan</h2><p>Dernière exécution connue</p></div>
          <span className={scanOk ? "workspace-pill" : "workspace-pill workspace-pill-neutral"}>{scanState}</span>
        </div>
        <div className="workspace-panel-body">
          <div className="workspace-health-list">
            <div className="workspace-health-row"><span>Tâches évaluées</span><strong>{scan?.tasks_total ?? "—"}</strong></div>
            <div className="workspace-health-row"><span>Tâches en échec</span><strong className={failures ? "workspace-value-warn" : "workspace-value-good"}>{scan?.tasks_failed ?? "—"}</strong></div>
            <div className="workspace-health-row"><span>Marchés scannés</span><strong>{scan ? `${markets} / ${totalMarkets}` : "—"}</strong></div>
            <div className="workspace-health-row"><span>Terminé à (UTC)</span><strong>{formatUtc(scan?.completed_at)}</strong></div>
            <div className="workspace-health-row"><span>Candidats dans la réponse</span><strong>{snapshot.candidates.length}</strong></div>
          </div>
          <div className="workspace-alert" style={{ marginTop: 16, marginBottom: 0 }}>
            Un scan sans erreur confirme l'exécution du pipeline, pas la rentabilité des stratégies.
          </div>
        </div>
      </section>
    </div>

    <div className="workspace-section-list" style={{ marginTop: 16 }}>
      <section className="workspace-section-item">
        <h3>La nouvelle interface est en construction</h3>
        <p>Cette route est un aperçu parallèle. L'ancienne interface reste intacte pendant que les marchés live, les graphiques, le Laboratoire et le journal sont migrés et testés.</p>
      </section>
    </div>
  </div>;
}
