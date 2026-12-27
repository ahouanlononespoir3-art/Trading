export type WorkspaceScan = {
  id?: string;
  status?: string;
  started_at?: string;
  completed_at?: string;
  markets_total?: number;
  markets_scanned?: number;
  tasks_total?: number;
  tasks_failed?: number;
  candidates_saved?: number;
  metadata?: Record<string, unknown>;
};

export type WorkspaceCandidate = {
  id: number;
  symbol: string;
  market_name: string;
  timeframe: string;
  strategy: string;
  direction: "long" | "short";
  entry: number;
  stop_loss: number;
  take_profit: number;
  candle_at: string;
  rationale?: unknown;
  status: string;
  created_at?: string | null;
};

export type WorkspaceSnapshot = {
  connection: "CONNECTED" | "CONFIG_MISSING" | "ERROR";
  scan: WorkspaceScan | null;
  candidates: WorkspaceCandidate[];
  error: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Server-side, read-only snapshot. No service-role credential is used or exposed. */
export async function loadWorkspaceSnapshot(): Promise<WorkspaceSnapshot> {
  const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!baseUrl || !publishableKey) {
    return { connection: "CONFIG_MISSING", scan: null, candidates: [], error: "Configuration publique Supabase absente." };
  }

  try {
    const headers = {
      apikey: publishableKey,
      Authorization: `Bearer ${publishableKey}`,
      "Content-Type": "application/json",
    };
    const [scanResponse, candidatesResponse] = await Promise.all([
      fetch(`${baseUrl}/rest/v1/rpc/get_latest_deriv_scan`, { method: "POST", headers, body: "{}", cache: "no-store", signal: AbortSignal.timeout(8_000) }),
      fetch(`${baseUrl}/rest/v1/rpc/get_latest_deriv_candidates`, { method: "POST", headers, body: JSON.stringify({ row_limit: 100 }), cache: "no-store", signal: AbortSignal.timeout(8_000) }),
    ]);
    if (!scanResponse.ok || !candidatesResponse.ok) {
      throw new Error(`Lecture Supabase impossible (${scanResponse.status}/${candidatesResponse.status}).`);
    }
    const [scanPayload, candidatesPayload]: [unknown, unknown] = await Promise.all([
      scanResponse.json(), candidatesResponse.json(),
    ]);
    const scan = isRecord(scanPayload) ? scanPayload as WorkspaceScan : null;
    const candidates = Array.isArray(candidatesPayload)
      ? candidatesPayload.filter((item): item is WorkspaceCandidate =>
          isRecord(item) && typeof item.id === "number" && Number.isSafeInteger(item.id) && typeof item.symbol === "string" &&
          typeof item.market_name === "string" && typeof item.timeframe === "string" &&
          typeof item.strategy === "string" && typeof item.candle_at === "string" &&
          (item.created_at === undefined || item.created_at === null || typeof item.created_at === "string") && typeof item.status === "string" && (item.direction === "long" || item.direction === "short") &&
          [item.entry, item.stop_loss, item.take_profit].every(value => typeof value === "number" && Number.isFinite(value)))
      : [];
    return { connection: "CONNECTED", scan, candidates, error: null };
  } catch (error) {
    return {
      connection: "ERROR", scan: null, candidates: [],
      error: error instanceof Error ? error.message : "Lecture du serveur indisponible.",
    };
  }
}

export function formatPrice(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value)
    ? value.toLocaleString("fr-FR", { maximumFractionDigits: 5 })
    : "—";
}

export function formatUtc(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("fr-FR", { timeZone: "UTC", dateStyle: "short", timeStyle: "medium" }) + " UTC";
}
