import { NextResponse } from "next/server";
import { cookies } from "next/headers";
export const runtime = "nodejs";
export async function POST() {
  const jar = await cookies(), access = jar.get("trading_access_token")?.value;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (access && url && key) await fetch(url + "/auth/v1/logout", { method: "POST", headers: { apikey: key, Authorization: "Bearer " + access }, cache: "no-store" }).catch(() => undefined);
  for (const name of ["trading_access_token", "trading_refresh_token", "trading_access_expires_at"]) jar.delete(name);
  return NextResponse.json({ ok: true });
}
