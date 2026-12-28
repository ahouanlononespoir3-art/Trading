export type Drawing = {
  id: number;
  kind: "rectangle" | "long" | "short" | "horizontal" | "vertical" | "trendline" | "fibonacci";
  symbol: string;
  timeframe: string;
  x: number;
  y: number;
  w: number;
  h: number;
  startEpoch?: number;
  endEpoch?: number;
  topPrice?: number;
  bottomPrice?: number;
  entryPrice?: number;
  source?: "signal";
};

const KINDS = new Set<Drawing["kind"]>(["rectangle", "long", "short", "horizontal", "vertical", "trendline", "fibonacci"]);
const TIMEFRAMES = new Set(["M1", "M15", "H1", "H4", "D1"]);
const MAX_DRAWINGS = 500;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

function isDrawing(value: unknown): value is Drawing {
  if (!value || typeof value !== "object") return false;
  const d = value as Record<string, unknown>;
  if (!finite(d.id) || d.id <= 0 || !Number.isSafeInteger(d.id) ||
      typeof d.kind !== "string" || !KINDS.has(d.kind as Drawing["kind"]) ||
      typeof d.symbol !== "string" || !d.symbol.trim() || d.symbol.length > 100 ||
      typeof d.timeframe !== "string" || !TIMEFRAMES.has(d.timeframe) ||
      ![d.x, d.y, d.w, d.h].every(finite) ||
      Math.abs(d.x as number) > 1_000_000 || Math.abs(d.y as number) > 1_000_000 ||
      Math.abs(d.w as number) > 1_000_000 || Math.abs(d.h as number) > 1_000_000 ||
      (d.w as number) < 0 || (d.h as number) < 0 ||
      (d.source !== undefined && d.source !== "signal")) return false;
  for (const key of ["startEpoch", "endEpoch", "topPrice", "bottomPrice", "entryPrice"] as const) {
    if (d[key] !== undefined && (!finite(d[key]) || Math.abs(d[key] as number) > 1e15)) return false;
  }
  for (const key of ["topPrice", "bottomPrice", "entryPrice"] as const) {
    if (d[key] !== undefined && (d[key] as number) <= 0) return false;
  }
  if (d.kind === "long" || d.kind === "short") {
    if (!finite(d.entryPrice) || !finite(d.topPrice) || !finite(d.bottomPrice) ||
        (d.bottomPrice as number) >= (d.topPrice as number) ||
        (d.entryPrice as number) < (d.bottomPrice as number) ||
        (d.entryPrice as number) > (d.topPrice as number)) return false;
  }
  return true;
}

/** Loads chart drawings defensively, dropping malformed and duplicate records. */
export function parseDrawings(raw: string | null): Drawing[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const seen = new Set<number>();
    const result: Drawing[] = [];
    for (const item of value) {
      if (!isDrawing(item) || seen.has(item.id)) continue;
      seen.add(item.id);
      result.push(item);
      if (result.length >= MAX_DRAWINGS) break;
    }
    return result;
  } catch {
    return [];
  }
}
