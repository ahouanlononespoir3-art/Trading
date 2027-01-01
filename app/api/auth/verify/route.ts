import { NextResponse } from "next/server";
import { cookies } from "next/headers";
export const runtime = "nodejs";
const secure = process.env.NODE_ENV === "production";
export async function POST(request: Request) {
  try {
    const { email, token } = await request.json();
    if (typeof email !== "string" || typeof token !== "string" || !/^\d{6,8}$/.test(token.trim())) return NextResponse.json({ error: "Code de vérification invalide." }, { status: 400 });
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return NextResponse.json({ error: "Authentification non configurée." }, { status: 503 });
    const response = await fetch(url + "/auth/v1/verify", { method: "POST", headers: { apikey: key, "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim().toLowerCase(), token: token.trim(), type: "email" }), cache: "no-store" });
    if (!response.ok) return NextResponse.json({ error: "Code expiré ou incorrect. Demande un nouveau code." }, { status: 401 });
    const session = await response.json();
    if (typeof session.access_token !== "string" || typeof session.refresh_token !== "string") return NextResponse.json({ error: "Session d'authentification incomplète." }, { status: 502 });
    const jar = await cookies(), options = { httpOnly: true, secure, sameSite: "lax" as const, path: "/", priority: "high" as const };
    jar.set("trading_access_token", session.access_token, { ...options, maxAge: Math.max(60, Number(session.expires_in || 3600)) });
    jar.set("trading_refresh_token", session.refresh_token, { ...options, maxAge: 60 * 60 * 24 * 30 });
    jar.set("trading_access_expires_at", String(Date.now() + Number(session.expires_in || 3600) * 1000), { ...options, maxAge: Math.max(60, Number(session.expires_in || 3600)) });
    return NextResponse.json({ ok: true });
  } catch { return NextResponse.json({ error: "Vérification impossible." }, { status: 400 }); }
}
