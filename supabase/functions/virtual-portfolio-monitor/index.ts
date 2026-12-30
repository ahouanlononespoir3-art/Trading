import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { sendTelegramNotification } from "../_shared/telegram.ts";

type Position = {
  id: string; engine_id: "DERIV" | "QUANT_1"; signal_id: string; symbol: string;
  side: "BUY" | "SELL"; entry: number; stop_loss: number; take_profit: number;
  current_price: number; quantity: number; point_value: number; status: "OPEN";
};

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return Response.json({ error: "POST requis" }, { status: 405 });
  const base = Deno.env.get("SUPABASE_URL") || "";
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!base || !key) return Response.json({ error: "Configuration absente" }, { status: 500 });

  const supplied = req.headers.get("x-worker-secret") || "";
  const headers = { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" };
  const auth = await fetch(base + "/rest/v1/rpc/verify_deriv_worker_secret", {
    method: "POST", headers, body: JSON.stringify({ candidate: supplied }),
  });
  if (!auth.ok || await auth.json() !== true) return Response.json({ error: "Non autorise" }, { status: 401 });

  const rest = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(base + "/rest/v1/" + path, {
      ...init, headers: { ...headers, ...(init.headers || {}) },
    });
    const body = await response.text();
    if (!response.ok) throw new Error("DB " + response.status + " " + body.slice(0, 300));
    return body ? JSON.parse(body) : null;
  };

  // Consume only signals already promoted by a trusted engine governance worker.
  // The database RPC applies idempotency and the independent virtual risk cap.
  const monitorStartedAt = Date.now();
  const allocations: Record<string, number> = {};
  const equitySnapshots: Record<string, unknown> = {};
  for (const engineId of ["DERIV", "QUANT_1"] as const) {
    equitySnapshots[engineId] = await rest("rpc/record_virtual_portfolio_equity_snapshot", { method: "POST", body: JSON.stringify({ p_engine_id: engineId }) });
  }
  for (const engineId of ["DERIV", "QUANT_1"] as const) {
    const result = await rest("rpc/allocate_confirmed_virtual_signals", {
      method: "POST", body: JSON.stringify({ p_engine_id: engineId }),
    });
    allocations[engineId] = Number(result || 0);
  }
  const positions = await rest("virtual_positions?status=eq.OPEN&select=id,engine_id,signal_id,symbol,side,entry,stop_loss,take_profit,current_price,quantity,point_value,opened_at") as Position[];
  for (const position of positions.filter(p => Date.parse((p as any).opened_at || "") >= monitorStartedAt - 90_000)) {
    await sendTelegramNotification({ engineId: position.engine_id, eventType: "position_opened", eventKey: position.id, message: "POSITION VIRTUELLE OUVERTE · " + position.engine_id + "\nMarché : " + position.symbol + "\nDirection : " + position.side + "\nEntrée : " + position.entry + "\nSL : " + position.stop_loss + "\nTP : " + position.take_profit + "\nAucun ordre réel n'a été envoyé." });
  }
  if (!positions.length) {
    for (const engineId of ["DERIV", "QUANT_1"] as const) equitySnapshots[engineId] = await rest("rpc/record_virtual_portfolio_equity_snapshot", { method: "POST", body: JSON.stringify({ p_engine_id: engineId }) });
    return Response.json({ status: "idle", open_positions: 0, checked: 0, closed: 0, stale: 0, allocations, equity_snapshots: equitySnapshots });
  }

  const symbols = [...new Set(positions.map((p) => p.symbol))];
  const quotes = new Map<string, { price: number; epoch: number }>();
  const ws = new WebSocket("wss://api.derivws.com/trading/v1/options/ws/public");
  const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  let requestId = 0;
  const ask = (payload: Record<string, unknown>) => new Promise<any>((resolve, reject) => {
    const id = ++requestId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error("Deriv timeout")); }, 8000);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ ...payload, req_id: id }));
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Deriv connexion timeout")), 10000);
      ws.onopen = () => { clearTimeout(timer); resolve(); };
      ws.onerror = () => { clearTimeout(timer); reject(new Error("Deriv WebSocket error")); };
      ws.onmessage = (event) => {
        let data: any; try { data = JSON.parse(String(event.data)); } catch { return; }
        const id = Number(data.req_id || data.echo_req?.req_id || 0);
        const waiter = pending.get(id);
        if (!waiter) return;
        pending.delete(id); clearTimeout(waiter.timer);
        data.error ? waiter.reject(new Error(data.error.message || "Deriv error")) : waiter.resolve(data);
      };
      ws.onclose = () => {
        for (const waiter of pending.values()) { clearTimeout(waiter.timer); waiter.reject(new Error("Socket ferme")); }
        pending.clear();
      };
    });

    let stale = 0, closed = 0, updated = 0;
    const errors: string[] = [];
    // Fetch quotes in small parallel batches so a portfolio with many symbols
    // can still be monitored inside the scheduled worker's 30-second window.
    for (let offset = 0; offset < symbols.length; offset += 10) {
      const batch = symbols.slice(offset, offset + 10);
      const results: Array<{ symbol: string; price: number; epoch: number } | { symbol: string; error: string }> = await Promise.all(batch.map(async (symbol) => {
        try {
          const response = await ask({ ticks: symbol });
          const price = Number(response.tick?.quote), epoch = Number(response.tick?.epoch);
          const now = Math.floor(Date.now() / 1000);
          if (!Number.isFinite(price) || price <= 0 || !Number.isSafeInteger(epoch) || epoch <= 0 || now - epoch > 15 || epoch > now + 2) {
            return { symbol, error: "Cours absent ou périmé" };
          }
          return { symbol, price, epoch };
        } catch (error) { return { symbol, error: String(error) }; }
      }));
      for (const result of results) {
        if ("price" in result && "epoch" in result) quotes.set(result.symbol, { price: result.price, epoch: result.epoch });
        else { stale++; errors.push(result.symbol + ": " + result.error); }
      }
    }

    for (const position of positions) {
      const quote = quotes.get(position.symbol);
      if (!quote) continue;
      const hitTp = position.side === "BUY" ? quote.price >= Number(position.take_profit) : quote.price <= Number(position.take_profit);
      const hitSl = position.side === "BUY" ? quote.price <= Number(position.stop_loss) : quote.price >= Number(position.stop_loss);
      // Tick-by-tick quotes avoid guessing the order of TP/SL touches within a candle.
      if (hitTp && hitSl) { stale++; continue; }
      if (hitTp || hitSl) {
        const reason = hitTp ? "TP" : "SL";
        const target = hitTp ? Number(position.take_profit) : Number(position.stop_loss);
        const result = await rest("rpc/close_virtual_position", {
          method: "POST",
          body: JSON.stringify({
            p_engine_id: position.engine_id, p_position_id: position.id,
            p_close_price: target, p_closed_at: new Date(quote.epoch * 1000).toISOString(), p_reason: reason,
          }),
        });
        if (Array.isArray(result) && result.length) {
          closed++;
          const closedPosition = result[0] as Record<string, unknown>;
          await sendTelegramNotification({ engineId: position.engine_id, eventType: "position_closed", eventKey: position.id, message: "POSITION VIRTUELLE CLÔTURÉE · " + position.engine_id + "\nMarché : " + position.symbol + "\nRésultat : " + reason + "\nPrix de sortie : " + target + "\nP/L réalisé : " + String(closedPosition.realized_pnl ?? "voir portefeuille") + "\nSimulation uniquement." });
        }
      } else {
        const direction = position.side === "BUY" ? 1 : -1;
        const floating = (quote.price - Number(position.entry)) * direction * Number(position.quantity) * Number(position.point_value);
        await rest("virtual_positions?id=eq." + encodeURIComponent(position.id) + "&engine_id=eq." + position.engine_id + "&status=eq.OPEN", {
          method: "PATCH", headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ current_price: quote.price, floating_pnl: floating }),
        });
        updated++;
      }
    }
    for (const engineId of ["DERIV", "QUANT_1"] as const) equitySnapshots[engineId] = await rest("rpc/record_virtual_portfolio_equity_snapshot", { method: "POST", body: JSON.stringify({ p_engine_id: engineId }) });
    return Response.json({ status: errors.length ? "partial" : "completed", open_positions: positions.length, symbols: symbols.length, updated, closed, stale, allocations, equity_snapshots: equitySnapshots, errors });
  } catch (error) {
    return Response.json({ error: String(error) }, { status: 500 });
  } finally {
    ws.close();
  }
});
