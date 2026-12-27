import type { TimeframeCode } from "../market-data/types";
import { STRATEGY_IDS, type StrategyId, type StrategyMaturity } from "./types";

export type StrategyDefinition = {
  id: StrategyId;
  version: string;
  name: string;
  summary: string;
  maturity: StrategyMaturity;
  evidence: "NOT_TESTED" | "TECHNICALLY_TESTED" | "FORWARD_TRACKING" | "INDEPENDENTLY_VALIDATED";
  enabled: boolean;
  supportedTimeframes: readonly TimeframeCode[];
  minimumClosedCandles: number;
  limitations: readonly string[];
};

const ALL_TIMEFRAMES: readonly TimeframeCode[] = ["M1", "M15", "H1", "H4", "D1"];

/**
 * The registry is descriptive metadata, not a performance ranking.
 * All currently implemented detectors remain research-only until independent evidence exists.
 */
export const STRATEGY_REGISTRY: readonly StrategyDefinition[] = [
  {
    id: "ema-pullback", version: "0.1.0", name: "EMA Trend Pullback",
    summary: "Recherche un repli vers l'EMA 20 dans une tendance EMA 20/EMA 50.",
    maturity: "RESEARCH", evidence: "TECHNICALLY_TESTED", enabled: true,
    supportedTimeframes: ALL_TIMEFRAMES, minimumClosedCandles: 100,
    limitations: ["Règles déterministes simples ; aucun résultat indépendant ne démontre une rentabilité."],
  },
  {
    id: "rsi-reversal", version: "0.1.0", name: "RSI Reversal",
    summary: "Recherche une condition RSI extrême suivie d'une clôture de confirmation.",
    maturity: "RESEARCH", evidence: "TECHNICALLY_TESTED", enabled: true,
    supportedTimeframes: ALL_TIMEFRAMES, minimumClosedCandles: 100,
    limitations: ["Les seuils RSI sont des hypothèses de recherche et ne sont pas calibrés par régime."],
  },
  {
    id: "bollinger-reentry", version: "0.1.0", name: "Bollinger Re-entry",
    summary: "Recherche une réintégration des bandes après une clôture extérieure.",
    maturity: "RESEARCH", evidence: "TECHNICALLY_TESTED", enabled: true,
    supportedTimeframes: ALL_TIMEFRAMES, minimumClosedCandles: 100,
    limitations: ["La règle ne filtre pas encore explicitement les tendances fortes et les changements de volatilité."],
  },
  {
    id: "donchian-breakout", version: "0.1.0", name: "Donchian Breakout",
    summary: "Recherche une clôture au-delà du canal Donchian des périodes précédentes.",
    maturity: "RESEARCH", evidence: "TECHNICALLY_TESTED", enabled: true,
    supportedTimeframes: ALL_TIMEFRAMES, minimumClosedCandles: 100,
    limitations: ["Le breakout doit être évalué avec les coûts, les fausses cassures et les conditions de marché."],
  },
  {
    id: "momentum-expansion", version: "0.1.0", name: "Momentum Expansion",
    summary: "Recherche un déplacement directionnel récent supérieur à un seuil ATR.",
    maturity: "RESEARCH", evidence: "TECHNICALLY_TESTED", enabled: true,
    supportedTimeframes: ALL_TIMEFRAMES, minimumClosedCandles: 100,
    limitations: ["Le seuil ATR est une règle initiale ; le retard d'entrée et les retours rapides ne sont pas encore modélisés."],
  },
];

export function getStrategyDefinition(id: StrategyId): StrategyDefinition | undefined {
  return STRATEGY_REGISTRY.find(definition => definition.id === id);
}

export function listEnabledStrategies(): StrategyDefinition[] {
  return STRATEGY_REGISTRY.filter(definition => definition.enabled && definition.maturity !== "RETIRED");
}

export function isKnownStrategyId(value: string): value is StrategyId {
  return (STRATEGY_IDS as readonly string[]).includes(value);
}
