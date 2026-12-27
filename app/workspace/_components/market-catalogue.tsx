"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { buildDerivCatalogue, getSyntheticIndices } from "../../../src/domain/market-data/catalog";
import type { MarketInstrument } from "../../../src/domain/market-data/types";

type CatalogueState = "CONNECTING" | "READY" | "ERROR";

export function MarketCatalogue() {
  const [instruments, setInstruments] = useState<MarketInstrument[]>([]);
  const [state, setState] = useState<CatalogueState>("CONNECTING");
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("ALL");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [favoritesReady, setFavoritesReady] = useState(false);
  const [retry, setRetry] = useState(0);
  const [diagnostics, setDiagnostics] = useState({ invalidRows: 0, duplicateSymbols: 0 });

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("deriv-intelligence-market-favorites-v1") ?? "[]");
      if (Array.isArray(stored)) setFavorites(stored.filter((item): item is string => typeof item === "string"));
    } catch {
      setFavorites([]);
    } finally {
      setFavoritesReady(true);
    }
  }, []);

  useEffect(() => {
    if (!favoritesReady) return;
    try { localStorage.setItem("deriv-intelligence-market-favorites-v1", JSON.stringify(favorites)); } catch { /* optional local preference */ }
  }, [favorites, favoritesReady]);

  useEffect(() => {
    let cancelled = false;
    let socket: WebSocket | null = null;
    let resolved = false;
    const timeout = setTimeout(() => {
      if (!cancelled) {
        resolved = true;
        setState("ERROR");
        setError("Le catalogue Deriv n'a pas répondu dans le délai prévu.");
        socket?.close();
      }
    }, 10_000);

    setState("CONNECTING");
    setError("");
    try {
      socket = new WebSocket("wss://api.derivws.com/trading/v1/options/ws/public");
      socket.onopen = () => {
        if (!cancelled && socket?.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ active_symbols: "brief", req_id: 1 }));
        }
      };
      socket.onmessage = event => {
        if (cancelled) return;
        try {
          const message = JSON.parse(String(event.data));
          if (message.error) {
            resolved = true;
            setError(String(message.error.message ?? "Réponse Deriv invalide."));
            setState("ERROR");
            clearTimeout(timeout);
            socket?.close();
            return;
          }
          if (message.msg_type !== "active_symbols" || !Array.isArray(message.active_symbols)) return;
          const result = buildDerivCatalogue(message);
          const synthetic = getSyntheticIndices(result.instruments);
          resolved = true;
          setInstruments(synthetic);
          setDiagnostics({ invalidRows: result.invalidRows, duplicateSymbols: result.duplicateSymbols });
          setState("READY");
          clearTimeout(timeout);
          socket?.close();
        } catch {
          resolved = true;
          setState("ERROR");
          setError("Impossible de lire le catalogue reçu de Deriv.");
          clearTimeout(timeout);
          socket?.close();
        }
      };
      socket.onerror = () => {
        resolved = true;
        if (!cancelled) {
          setState("ERROR");
          setError("Connexion au catalogue Deriv impossible. Vérifie le réseau puis réessaie.");
        }
        clearTimeout(timeout);
      };
      socket.onclose = () => {
        if (!cancelled && !resolved) {
          setState("ERROR");
          setError("La connexion Deriv s'est fermée avant la réception du catalogue.");
        }
      };
    } catch {
      resolved = true;
      setState("ERROR");
      setError("Le navigateur n'a pas pu ouvrir le WebSocket Deriv.");
      clearTimeout(timeout);
    }

    return () => {
      cancelled = true;
      clearTimeout(timeout);
      socket?.close();
    };
  }, [retry]);

  const groups = useMemo(() => ["ALL", ...Array.from(new Set(instruments.map(item => item.submarket || "Autres"))).sort()], [instruments]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return instruments.filter(item => {
      const matchesQuery = !needle || item.symbol.toLowerCase().includes(needle) || item.displayName.toLowerCase().includes(needle);
      const matchesGroup = group === "ALL" || (item.submarket || "Autres") === group;
      const matchesFavorite = !favoritesOnly || favorites.includes(item.symbol);
      return matchesQuery && matchesGroup && matchesFavorite;
    });
  }, [instruments, query, group, favoritesOnly, favorites]);

  const toggleFavorite = (symbol: string) => {
    setFavorites(current => current.includes(symbol) ? current.filter(item => item !== symbol) : [...current, symbol]);
  };

  return <section className="workspace-panel">
    <div className="workspace-panel-header">
      <div><h2>Catalogue Deriv</h2><p>Indices synthétiques découverts depuis le flux officiel, sans liste codée en dur.</p></div>
      <span className={state === "READY" ? "workspace-pill" : "workspace-pill workspace-pill-neutral"}>{state === "READY" ? `${instruments.length} instruments` : state}</span>
    </div>
    <div className="workspace-panel-body">
      {state === "ERROR" && <div className="workspace-alert">{error}<button className="workspace-retry" onClick={() => setRetry(value => value + 1)}>Réessayer</button></div>}
      {state === "CONNECTING" && <div className="workspace-empty"><strong>Connexion au catalogue Deriv…</strong><p>Récupération des symboles disponibles. Aucun symbole n'est supposé ou inventé.</p></div>}
      {state === "READY" && instruments.length === 0 && <div className="workspace-empty"><strong>Aucun indice synthétique reçu</strong><p>Le catalogue a répondu, mais aucune ligne n’a été classée comme synthetic_index. Vérifie le flux Deriv et ses métadonnées.</p></div>}
      {state === "READY" && instruments.length > 0 && <>
        <div className="workspace-market-controls">
          <input aria-label="Rechercher un marché" value={query} onChange={event => setQuery(event.target.value)} placeholder="Rechercher un nom ou un symbole…" />
          <select aria-label="Filtrer par famille" value={group} onChange={event => setGroup(event.target.value)}>
            {groups.map(item => <option key={item} value={item}>{item === "ALL" ? "Toutes les familles" : item}</option>)}
          </select>
          <button className={favoritesOnly ? "workspace-filter-active" : ""} onClick={() => setFavoritesOnly(value => !value)}>★ Favoris {favorites.length ? `(${favorites.length})` : ""}</button>
        </div>
        <div className="workspace-market-list">
          {filtered.map(item => <article className="workspace-market-row" key={item.symbol}>
            <button className={favorites.includes(item.symbol) ? "workspace-star workspace-star-active" : "workspace-star"} aria-label={favorites.includes(item.symbol) ? "Retirer des favoris" : "Ajouter aux favoris"} onClick={() => toggleFavorite(item.symbol)}>★</button>
            <div className="workspace-market-name"><strong>{item.displayName}</strong><small>{item.symbol} · {item.submarket || "Famille non précisée"}</small></div>
            <span className={item.isTradingSuspended ? "workspace-market-state workspace-market-closed" : "workspace-market-state"}>{item.isTradingSuspended ? "Suspendu selon Deriv" : "Catalogue actif"}</span>
            <Link href={`/workspace/market/${encodeURIComponent(item.symbol)}`} className="workspace-market-open">Ouvrir</Link>
          </article>)}
          {!filtered.length && <div className="workspace-empty"><strong>Aucun marché correspondant</strong><p>Modifie la recherche ou le filtre de famille.</p></div>}
        </div>
        <div className="workspace-market-footnote">L'état « Catalogue actif » confirme uniquement la présence dans le catalogue, pas la fraîcheur d'un tick. L'état live sera affiché dans le poste de marché.</div>
        {(diagnostics.invalidRows > 0 || diagnostics.duplicateSymbols > 0) && <div className="workspace-market-footnote">Qualité du catalogue : {diagnostics.invalidRows} ligne(s) invalide(s), {diagnostics.duplicateSymbols} doublon(s) ignoré(s).</div>}
      </>}
    </div>
  </section>;
}
