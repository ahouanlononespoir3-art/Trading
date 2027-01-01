import { NextResponse } from "next/server";
import { cookies } from "next/headers";

export const runtime = "nodejs";
const sessionCookies = ["trading_access_token", "trading_refresh_token", "trading_access_expires_at"] as const;

export async function GET(request: Request) {
  const engine = new URL(request.url).searchParams.get("engineId");
  if (engine !== "DERIV" && engine !== "QUANT_1") return NextResponse.json({ error: "Moteur invalide." }, { status: 400 });
  const jar = await cookies();
  let access = jar.get(sessionCookies[0])?.value;
  const refresh = jar.get(sessionCookies[1])?.value;
  const expires = Number(jar.get(sessionCookies[2])?.value || 0);
  if (!access || !refresh) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return NextResponse.json({ error: "Service de statut non configuré." }, { status: 503 });
  if (expires < Date.now() + 60_000) {
    const refreshed = await fetch(url + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refresh }),
      cache: "no-store"
    });
    if (!refreshed.ok) {
      for (const name of sessionCookies) jar.delete(name);
      return NextResponse.json({ error: "Session expirée. Reconnecte-toi." }, { status: 401 });
    }
    const session = await refreshed.json();
    access = session.access_token;
    const secure = process.env.NODE_ENV === "production";
    const options = { httpOnly: true, secure, sameSite: "lax" as const, path: "/", priority: "high" as const };
    jar.set(sessionCookies[0], session.access_token, { ...options, maxAge: Math.max(60, Number(session.expires_in || 3600)) });
    jar.set(sessionCookies[1], session.refresh_token, { ...options, maxAge: 60 * 60 * 24 * 30 });
    jar.set(sessionCookies[2], String(Date.now() + Number(session.expires_in || 3600) * 1000), { ...options, maxAge: Math.max(60, Number(session.expires_in || 3600)) });
  }
  const response = await fetch(url + "/rest/v1/rpc/get_public_engine_health", {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + access, "Content-Type": "application/json" },
    body: JSON.stringify({ p_engine_id: engine }),
    cache: "no-store"
  });
  if (response.status === 401 || response.status === 403) return NextResponse.json({ error: "Accès au statut refusé." }, { status: 403 });
  if (!response.ok) return NextResponse.json({ error: "Lecture du statut indisponible." }, { status: 502 });
  const health = await response.json();
  if (!health) return NextResponse.json({ error: "Ce compte n'est pas autorisé à consulter ce moteur." }, { status: 403 });
  return NextResponse.json({ health }, { headers: { "Cache-Control": "private, no-store" } });
}
