import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { convertFxRate, type PortfolioCurrency } from "../../../../src/lib/engine/currency";
export const runtime = "nodejs";
const cookieNames = ["trading_access_token","trading_refresh_token","trading_access_expires_at"] as const;
export async function POST(request: Request) {
  try {
    const { engineId, targetCurrency } = await request.json();
    if ((engineId !== "DERIV" && engineId !== "QUANT_1") || !["XOF","EUR","USD"].includes(targetCurrency)) return NextResponse.json({ error: "Moteur ou devise invalide." }, { status: 400 });
    const jar = await cookies();
    let access = jar.get(cookieNames[0])?.value;
    const refresh = jar.get(cookieNames[1])?.value;
    const expires = Number(jar.get(cookieNames[2])?.value || 0);
    if (!access || !refresh) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return NextResponse.json({ error: "Service non configuré." }, { status: 503 });
    if (expires < Date.now() + 60_000) {
      const refreshed = await fetch(url + "/auth/v1/token?grant_type=refresh_token", { method: "POST", headers: { apikey: key, "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: refresh }), cache: "no-store" });
      if (!refreshed.ok) { for (const name of cookieNames) jar.delete(name); return NextResponse.json({ error: "Session expirée. Reconnecte-toi." }, { status: 401 }); }
      const session = await refreshed.json(); access = session.access_token;
      const secure = process.env.NODE_ENV === "production", options = { httpOnly: true, secure, sameSite: "lax" as const, path: "/", priority: "high" as const };
      jar.set(cookieNames[0], session.access_token, { ...options, maxAge: Math.max(60, Number(session.expires_in || 3600)) });
      jar.set(cookieNames[1], session.refresh_token, { ...options, maxAge: 60 * 60 * 24 * 30 });
      jar.set(cookieNames[2], String(Date.now() + Number(session.expires_in || 3600) * 1000), { ...options, maxAge: Math.max(60, Number(session.expires_in || 3600)) });
    }
    const authHeaders = { apikey: key, Authorization: "Bearer " + access, "Content-Type": "application/json" };
    const currentResponse = await fetch(url + "/rest/v1/rpc/get_public_virtual_portfolio", { method: "POST", headers: authHeaders, body: JSON.stringify({ p_engine_id: engineId }), cache: "no-store" });
    if (!currentResponse.ok) return NextResponse.json({ error: "Lecture du portefeuille refusée." }, { status: 403 });
    const current = await currentResponse.json();
    const from = current?.portfolio?.currency as PortfolioCurrency | undefined;
    if (!from || !["XOF","EUR","USD"].includes(from)) return NextResponse.json({ error: "Devise actuelle inconnue." }, { status: 409 });
    if (from === targetCurrency) return NextResponse.json({ changed: false, from, to: targetCurrency });
    let usdToEur=1,fxDate=new Date().toISOString().slice(0,10);
    if(from==="USD"||targetCurrency==="USD"){
      const fxResponse = await fetch("https://api.frankfurter.dev/v2/rate/usd/eur", { cache: "no-store", signal: AbortSignal.timeout(8000) });
      if (!fxResponse.ok) return NextResponse.json({ error: "Cours de change indisponible ; aucune conversion effectuée." }, { status: 503 });
      const fx = await fxResponse.json();usdToEur=Number(fx.rate);fxDate=String(fx.date);
    }
    const quote = convertFxRate(from, targetCurrency as PortfolioCurrency, usdToEur, fxDate);
    const converted = await fetch(url + "/rest/v1/rpc/convert_virtual_portfolio_currency", { method: "POST", headers: authHeaders, body: JSON.stringify({ p_engine_id: engineId, p_target_currency: targetCurrency, p_fx_rate: quote.rate, p_fx_date: quote.date, p_fx_source: quote.source }), cache: "no-store" });
    if (!converted.ok) return NextResponse.json({ error: "Conversion refusée par le contrôle propriétaire ou le portefeuille." }, { status: converted.status === 401 || converted.status === 403 ? 403 : 409 });
    const result = await converted.json();
    return NextResponse.json({ ...result, source: quote.source }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Conversion FX impossible. Le portefeuille n'a pas été modifié." }, { status: 502 });
  }
}
