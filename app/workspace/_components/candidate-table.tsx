import type { WorkspaceCandidate } from "../_lib/data";
import { formatPrice, formatUtc } from "../_lib/data";

export function CandidateTable({ candidates }: { candidates: WorkspaceCandidate[] }) {
  if (!candidates.length) {
    return <div className="workspace-empty">
      <strong>Aucun candidat dans le dernier scan</strong>
      <p>Ce résultat ne signifie pas qu'un signal a été manqué. Consulte l'état du dernier scan et la qualité des historiques.</p>
    </div>;
  }

  return <div className="workspace-table-wrap">
    <table className="workspace-table">
      <thead><tr>
        <th>Marché</th><th>Unité</th><th>Stratégie</th><th>Direction</th>
        <th>Entrée</th><th>Stop</th><th>Cible</th><th>Détecté (UTC)</th>
      </tr></thead>
      <tbody>
        {candidates.slice(0, 12).map(candidate => <tr key={candidate.id}>
          <td><strong>{candidate.market_name}</strong><small>{candidate.symbol}</small></td>
          <td>{candidate.timeframe}</td>
          <td>{candidate.strategy}</td>
          <td><span className={candidate.direction === "long" ? "direction direction-long" : "direction direction-short"}>{candidate.direction.toUpperCase()}</span></td>
          <td className="numeric">{formatPrice(candidate.entry)}</td>
          <td className="numeric">{formatPrice(candidate.stop_loss)}</td>
          <td className="numeric">{formatPrice(candidate.take_profit)}</td>
          <td>{formatUtc(candidate.created_at || candidate.candle_at)}</td>
        </tr>)}
      </tbody>
    </table>
  </div>;
}
