"use client";

import { useEffect, useState } from "react";

type EngineHealthData = {
  engine_id: "DERIV" | "QUANT_1";
  enabled: boolean;
  status: "idle" | "running" | "degraded" | "disabled" | string;
  last_started_at: string | null;
  last_completed_at: string | null;
  updated_at: string | null;
  has_error: boolean;
};

export function EngineHealth({ engineId }: { engineId: "DERIV" | "QUANT_1" }) {
  const [health, setHealth] = useState<EngineHealthData | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    const load = async () => {
      try {
        const response = await fetch("/api/engine-health?engineId=" + engineId, { cache: "no-store" });
        if (!response.ok) throw new Error("health_unavailable");
        const payload = await response.json();
        if (!active) return;
        setHealth(payload.health || null);
        setUnavailable(!payload.health);
      } catch {
        if (active) setUnavailable(true);
      }
    };
    void load();
    timer = setInterval(() => void load(), 60_000);
    return () => {
      active = false;
      if (timer) clearInterval(timer);
    };
  }, [engineId]);

  const state = unavailable || !health ? "unknown" : !health.enabled || health.status === "disabled" ? "disabled" : health.status === "degraded" || health.has_error ? "degraded" : health.status === "running" ? "running" : health.status === "idle" ? "healthy" : "unknown";
  const label = state === "healthy" ? "Opérationnel" : state === "running" ? "En analyse" : state === "degraded" ? "Dégradé" : state === "disabled" ? "Suspendu" : unavailable ? "Statut indisponible" : "Vérification";
  const lastRun = health?.last_completed_at ? new Date(health.last_completed_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : null;
  const palette = state === "healthy" ? { dot: "#55c58b", text: "#a7e4c2", border: "rgba(85,197,139,.24)", bg: "rgba(85,197,139,.08)" }
    : state === "running" ? { dot: "#78a9ff", text: "#b8d0ff", border: "rgba(120,169,255,.24)", bg: "rgba(120,169,255,.08)" }
    : state === "degraded" ? { dot: "#e58b73", text: "#f1b3a2", border: "rgba(229,139,115,.24)", bg: "rgba(229,139,115,.08)" }
    : { dot: "#8d98a8", text: "#c1c8d2", border: "rgba(141,152,168,.2)", bg: "rgba(141,152,168,.06)" };

  return (
    <span role="status" aria-live="polite" title={lastRun ? "Dernier cycle terminé : " + lastRun : "État du moteur"}
      style={{ display: "inline-flex", alignItems: "center", gap: 7, border: "1px solid " + palette.border, background: palette.bg, color: palette.text, borderRadius: 999, padding: "6px 10px", whiteSpace: "nowrap", fontSize: 10, lineHeight: 1.2 }}>
      <i aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 99, background: palette.dot, display: "inline-block", flexShrink: 0 }} />
      <span>{label}</span>
      {lastRun && <small style={{ opacity: .72, fontSize: 9 }}>· {lastRun}</small>}
    </span>
  );
}
