import { NextResponse } from "next/server";
import { cookies } from "next/headers";
export const runtime = "nodejs";
const names = ["trading_access_token", "trading_refresh_token", "trading_access_expires_at"] as const;
export async function GET() {
  const jar = await cookies();
  let access = jar.get(names[0])?.value;
  const refresh = jar.get(names[1])?.value;
  const expires = Number(jar.get(names[2])?.value || 0);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return NextResponse.json({ authenticated: false }, { status: 503 });
  if (!access || !refresh) return NextResponse.json({ authenticated: false }, { status: 401 });
  if (expires < Date.now() + 60_000) {
    const response = await fetch(url + "/auth/v1/token?grant_type=refresh_token", { method: "POST", headers: { apikey: key, "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: refresh }), cache: "no-store" });
    if (!response.ok) { for (const name of names) jar.delete(name); return NextResponse.json({ authenticated: false }, { status: 401 }); }
    const session = await response.json();
    access = session.access_token;
    const secure = process.env.NODE_ENV === "production", options = { httpOnly: true, secure, sameSite: "lax" as const, path: "/", priority: "high" as const };
    jar.set(names[0], session.access_token, { ...options, maxAge: Math.max(60, Number(session.expires_in || 3600)) });
    jar.set(names[1], session.refresh_token, { ...options, maxAge: 60 * 60 * 24 * 30 });
    jar.set(names[2], String(Date.now() + Number(session.expires_in || 3600) * 1000), { ...options, maxAge: Math.max(60, Number(session.expires_in || 3600)) });
  }
  const userResponse = await fetch(url + "/auth/v1/user", { headers: { apikey: key, Authorization: "Bearer " + access }, cache: "no-store" });
  return userResponse.ok ? NextResponse.json({ authenticated: true }) : NextResponse.json({ authenticated: false }, { status: 401 });
}
