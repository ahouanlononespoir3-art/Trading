export type EngineId = "DERIV" | "QUANT_1";
export type ResearchMetrics = {
  trades: number;
  expectancyR: number;
  profitFactor: number;
  maxDrawdownR: number;
  netR: number;
};
export type WalkForwardFold = {
  trades: number;
  expectancyR: number;
  profitFactor: number;
  maxDrawdownR: number;
};
export type PaperEvidence = ResearchMetrics & {
  observedDays: number;
  distinctSessions: number;
  dataQualityPass: boolean;
  executionModelPass: boolean;
};
export type PromotionEvidence = {
  discovery: ResearchMetrics;
  validation: ResearchMetrics;
  holdout: ResearchMetrics;
  stressedHoldout: ResearchMetrics;
  walkForward: WalkForwardFold[];
  paper: PaperEvidence;
  testedSymbols: string[];
  testedTimeframes: number[];
  dataAsOf: number;
};
export type PromotionDecision = {
  engineId: EngineId;
  approved: boolean;
  reasons: string[];
  checkedAt: number;
  evidenceDigest: string;
};
export type PromotionThresholds = {
  discoveryTrades: number;
  validationTrades: number;
  holdoutTrades: number;
  minimumExpectancyR: number;
  minimumProfitFactor: number;
  maximumDrawdownR: number;
  minimumWalkForwardFolds: number;
  minimumTradesPerFold: number;
  minimumPassingFoldRatio: number;
  paperTrades: number;
  paperDays: number;
  minimumPaperExpectancyR: number;
  minimumPaperProfitFactor: number;
  maximumDataAgeSeconds: number;
};

export const DEFAULT_PROMOTION_THRESHOLDS: Readonly<PromotionThresholds> = Object.freeze({
  discoveryTrades: 30,
  validationTrades: 20,
  holdoutTrades: 30,
  minimumExpectancyR: 0.05,
  minimumProfitFactor: 1.2,
  maximumDrawdownR: 8,
  minimumWalkForwardFolds: 3,
  minimumTradesPerFold: 15,
  minimumPassingFoldRatio: 2 / 3,
  paperTrades: 30,
  paperDays: 14,
  minimumPaperExpectancyR: 0.03,
  minimumPaperProfitFactor: 1.15,
  maximumDataAgeSeconds: 180,
});

function validMetrics(value: ResearchMetrics): boolean {
  return Number.isSafeInteger(value.trades) && value.trades >= 0 &&
    [value.expectancyR, value.profitFactor, value.maxDrawdownR, value.netR].every(Number.isFinite) &&
    value.profitFactor >= 0 && value.maxDrawdownR >= 0;
}

/**
 * Strict, deterministic promotion gate. It only authorizes a strategy version;
 * it never places orders. Each engine's evidence is evaluated in its own namespace.
 */
export function evaluatePromotionGate(
  engineId: EngineId,
  evidence: PromotionEvidence,
  now = Date.now(),
  thresholds: PromotionThresholds = DEFAULT_PROMOTION_THRESHOLDS,
): PromotionDecision {
  const reasons: string[] = [];
  if (engineId !== "DERIV" && engineId !== "QUANT_1") reasons.push("Moteur inconnu.");
  const metrics = [evidence.discovery, evidence.validation, evidence.holdout, evidence.stressedHoldout];
  if (metrics.some((item) => !validMetrics(item))) reasons.push("Métriques absentes, non finies ou invalides.");
  if (validMetrics(evidence.discovery) && evidence.discovery.trades < thresholds.discoveryTrades)
    reasons.push("Échantillon de découverte insuffisant.");
  if (validMetrics(evidence.validation) && evidence.validation.trades < thresholds.validationTrades)
    reasons.push("Échantillon de validation insuffisant.");
  if (validMetrics(evidence.holdout) && evidence.holdout.trades < thresholds.holdoutTrades)
    reasons.push("Test final indépendant insuffisant.");

  for (const [name, item] of [
    ["découverte", evidence.discovery],
    ["validation", evidence.validation],
    ["holdout", evidence.holdout],
    ["stress", evidence.stressedHoldout],
  ] as const) {
    if (!validMetrics(item)) continue;
    const minExpectancy = name === "stress" ? 0 : thresholds.minimumExpectancyR;
    if (item.expectancyR <= minExpectancy) reasons.push("Espérance insuffisante sur " + name + ".");
    if (item.profitFactor < (name === "stress" ? 1.05 : thresholds.minimumProfitFactor))
      reasons.push("Profit factor insuffisant sur " + name + ".");
    if (item.maxDrawdownR > thresholds.maximumDrawdownR)
      reasons.push("Drawdown excessif sur " + name + ".");
    if (item.netR <= 0) reasons.push("Résultat net non positif sur " + name + ".");
  }

  const folds = Array.isArray(evidence.walkForward) ? evidence.walkForward : [];
  const passingFolds = folds.filter((fold) =>
    Number.isSafeInteger(fold.trades) && fold.trades >= thresholds.minimumTradesPerFold &&
    Number.isFinite(fold.expectancyR) && fold.expectancyR > 0 &&
    Number.isFinite(fold.profitFactor) && fold.profitFactor >= 1.05 &&
    Number.isFinite(fold.maxDrawdownR) && fold.maxDrawdownR <= thresholds.maximumDrawdownR
  );
  if (folds.length < thresholds.minimumWalkForwardFolds) reasons.push("Nombre de fenêtres walk-forward insuffisant.");
  else if (passingFolds.length / folds.length < thresholds.minimumPassingFoldRatio)
    reasons.push("Robustesse walk-forward insuffisante.");

  const paper = evidence.paper;
  if (!paper || !validMetrics(paper)) reasons.push("Preuves de paper trading invalides.");
  else {
    if (paper.trades < thresholds.paperTrades) reasons.push("Historique paper trading insuffisant.");
    if (paper.observedDays < thresholds.paperDays) reasons.push("Durée d'observation paper trading insuffisante.");
    if (paper.expectancyR <= thresholds.minimumPaperExpectancyR) reasons.push("Espérance paper trading insuffisante.");
    if (paper.profitFactor < thresholds.minimumPaperProfitFactor) reasons.push("Profit factor paper trading insuffisant.");
    if (paper.maxDrawdownR > thresholds.maximumDrawdownR) reasons.push("Drawdown paper trading excessif.");
    if (!paper.dataQualityPass) reasons.push("Contrôle qualité des données non validé.");
    if (!paper.executionModelPass) reasons.push("Modèle de coûts et d'exécution non validé.");
  }

  if (!Array.isArray(evidence.testedSymbols) || evidence.testedSymbols.length < 1)
    reasons.push("Aucun marché testé.");
  if (!Array.isArray(evidence.testedTimeframes) || evidence.testedTimeframes.length < 1)
    reasons.push("Aucune unité de temps testée.");
  if (!Number.isFinite(evidence.dataAsOf) || now - evidence.dataAsOf > thresholds.maximumDataAgeSeconds * 1000 ||
      evidence.dataAsOf > now + 5_000) reasons.push("Données trop anciennes ou horodatage invalide.");

  const canonical = JSON.stringify({ engineId, evidence });
  let hash = 2166136261;
  for (let i = 0; i < canonical.length; i++) hash = Math.imul(hash ^ canonical.charCodeAt(i), 16777619);
  const evidenceDigest = (hash >>> 0).toString(16).padStart(8, "0");
  return { engineId, approved: reasons.length === 0, reasons, checkedAt: now, evidenceDigest };
}

export type LiveHealth = {
  recentTrades: number;
  expectancyR: number;
  profitFactor: number;
  maxDrawdownR: number;
  dataFresh: boolean;
  consecutiveErrors: number;
};
export type SuspensionDecision = { suspend: boolean; reasons: string[] };

export function evaluateSuspensionGate(
  health: LiveHealth,
  thresholds: { minimumTrades?: number; minimumExpectancyR?: number; minimumProfitFactor?: number; maximumDrawdownR?: number; maxConsecutiveErrors?: number } = {},
): SuspensionDecision {
  const minTrades = thresholds.minimumTrades ?? 20;
  const reasons: string[] = [];
  if (!Number.isSafeInteger(health.recentTrades) || health.recentTrades < 0 ||
      ![health.expectancyR, health.profitFactor, health.maxDrawdownR].every(Number.isFinite))
    return { suspend: true, reasons: ["Mesures de surveillance invalides : suspension de sécurité."] };
  if (!health.dataFresh) reasons.push("Données de marché périmées.");
  if (health.consecutiveErrors >= (thresholds.maxConsecutiveErrors ?? 3))
    reasons.push("Trop d'erreurs consécutives.");
  if (health.recentTrades >= minTrades) {
    if (health.expectancyR < (thresholds.minimumExpectancyR ?? -0.02)) reasons.push("Espérance récente dégradée.");
    if (health.profitFactor < (thresholds.minimumProfitFactor ?? 0.9)) reasons.push("Profit factor récent dégradé.");
    if (health.maxDrawdownR > (thresholds.maximumDrawdownR ?? 8)) reasons.push("Drawdown récent dépassé.");
  }
  return { suspend: reasons.length > 0, reasons };
}

export function assertEngineIsolation(expected: EngineId, recordEngineId: string): void {
  if (expected !== recordEngineId) throw new Error("Violation d'isolation : données " + recordEngineId + " refusées par " + expected + ".");
}
