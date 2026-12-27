import type { MarketCandle } from "./types";

export type CandleIssueCode =
  | "INVALID_TIMEFRAME"
  | "EMPTY_SERIES"
  | "INVALID_TIMESTAMP"
  | "MISALIGNED_TIMESTAMP"
  | "INVALID_OHLC"
  | "DUPLICATE_TIMESTAMP"
  | "OUT_OF_ORDER"
  | "GAP"
  | "FUTURE_CANDLE"
  | "OPEN_CANDLE"
  | "INSUFFICIENT_CANDLES";

export type CandleIssue = {
  code: CandleIssueCode;
  index?: number;
  epoch?: number;
  severity: "warning" | "error";
  message: string;
};

export type CandleSeriesInspection = {
  status: "GOOD" | "DEGRADED" | "INCOMPLETE" | "INVALID";
  usable: boolean;
  totalCandles: number;
  closedCandles: number;
  latestClosedEpoch: number | null;
  largestGapIntervals: number;
  issues: CandleIssue[];
};

export type CandleInspectionOptions = {
  nowEpoch?: number;
  minimumClosedCandles?: number;
  /** Allows a bounded gap for legacy feeds; any gap is still reported. */
  maximumGapIntervals?: number;
};

/**
 * Inspect a candle series without silently sorting, dropping or repairing rows.
 * The original order is part of the evidence: duplicates and disorder are errors.
 */
export function inspectCandleSeries(
  candles: readonly MarketCandle[],
  timeframeSeconds: number,
  options: CandleInspectionOptions = {},
): CandleSeriesInspection {
  const issues: CandleIssue[] = [];
  const nowEpoch = options.nowEpoch ?? Math.floor(Date.now() / 1000);
  const minimumClosedCandles = options.minimumClosedCandles ?? 1;
  const maximumGapIntervals = options.maximumGapIntervals ?? 1;
  const result = (status: CandleSeriesInspection["status"], closedCandles = 0, latestClosedEpoch: number | null = null, largestGapIntervals = 0): CandleSeriesInspection => ({
    status, usable: status === "GOOD" || status === "DEGRADED",
    totalCandles: Array.isArray(candles) ? candles.length : 0,
    closedCandles, latestClosedEpoch, largestGapIntervals, issues,
  });

  if (!Number.isSafeInteger(timeframeSeconds) || timeframeSeconds <= 0 ||
      !Number.isFinite(nowEpoch) || !Number.isSafeInteger(minimumClosedCandles) || minimumClosedCandles < 1 ||
      !Number.isSafeInteger(maximumGapIntervals) || maximumGapIntervals < 1) {
    issues.push({ code: "INVALID_TIMEFRAME", severity: "error", message: "Unité de temps ou paramètres d'inspection invalides." });
    return result("INVALID");
  }
  if (!Array.isArray(candles) || candles.length === 0) {
    issues.push({ code: "EMPTY_SERIES", severity: "error", message: "Aucune bougie reçue." });
    return result("INCOMPLETE");
  }

  let previousEpoch: number | null = null;
  let largestGapIntervals = 0;
  let closedCandles = 0;
  let latestClosedEpoch: number | null = null;

  candles.forEach((candle, index) => {
    if (!candle || !Number.isSafeInteger(candle.epoch) || candle.epoch <= 0) {
      issues.push({ code: "INVALID_TIMESTAMP", index, severity: "error", message: "Horodatage de bougie invalide." });
      return;
    }
    if (candle.epoch % timeframeSeconds !== 0) {
      issues.push({ code: "MISALIGNED_TIMESTAMP", index, epoch: candle.epoch, severity: "error", message: "Horodatage non aligné sur l'unité de temps." });
    }
    if (![candle.open, candle.high, candle.low, candle.close].every(Number.isFinite) ||
        candle.open <= 0 || candle.high <= 0 || candle.low <= 0 || candle.close <= 0 ||
        candle.high < Math.max(candle.open, candle.close, candle.low) ||
        candle.low > Math.min(candle.open, candle.close, candle.high)) {
      issues.push({ code: "INVALID_OHLC", index, epoch: candle.epoch, severity: "error", message: "Valeurs OHLC incohérentes ou non positives." });
    }
    if (candle.epoch > nowEpoch + 1) {
      issues.push({ code: "FUTURE_CANDLE", index, epoch: candle.epoch, severity: "error", message: "Bougie horodatée dans le futur." });
    }
    if (previousEpoch !== null) {
      const delta = candle.epoch - previousEpoch;
      if (delta === 0) {
        issues.push({ code: "DUPLICATE_TIMESTAMP", index, epoch: candle.epoch, severity: "error", message: "Horodatage dupliqué." });
      } else if (delta < 0) {
        issues.push({ code: "OUT_OF_ORDER", index, epoch: candle.epoch, severity: "error", message: "Les bougies ne sont pas en ordre chronologique." });
      } else if (delta % timeframeSeconds !== 0) {
        issues.push({ code: "MISALIGNED_TIMESTAMP", index, epoch: candle.epoch, severity: "error", message: "Intervalle entre bougies non aligné." });
      } else if (delta > timeframeSeconds) {
        const gapIntervals = delta / timeframeSeconds;
        largestGapIntervals = Math.max(largestGapIntervals, gapIntervals);
        issues.push({
          code: "GAP", index, epoch: candle.epoch,
          severity: gapIntervals > maximumGapIntervals ? "error" : "warning",
          message: `Trou de données : ${gapIntervals - 1} intervalle(s) manquant(s).`,
        });
      }
    }
    previousEpoch = candle.epoch;
    if (candle.epoch + timeframeSeconds <= nowEpoch + 1) {
      closedCandles++;
      latestClosedEpoch = candle.epoch;
    } else {
      issues.push({ code: "OPEN_CANDLE", index, epoch: candle.epoch, severity: "warning", message: "La dernière bougie n'est pas encore clôturée." });
    }
  });

  if (closedCandles < minimumClosedCandles) {
    issues.push({ code: "INSUFFICIENT_CANDLES", severity: "warning", message: `Historique clôturé insuffisant : ${closedCandles}/${minimumClosedCandles}.` });
  }
  if (issues.some(issue => issue.severity === "error")) return result("INVALID", closedCandles, latestClosedEpoch, largestGapIntervals);
  if (closedCandles < minimumClosedCandles || issues.some(issue => issue.code === "OPEN_CANDLE") ||
      issues.some(issue => issue.code === "GAP" && issue.severity === "error")) {
    return result("INCOMPLETE", closedCandles, latestClosedEpoch, largestGapIntervals);
  }
  if (issues.length > 0) return result("DEGRADED", closedCandles, latestClosedEpoch, largestGapIntervals);
  return result("GOOD", closedCandles, latestClosedEpoch, largestGapIntervals);
}
