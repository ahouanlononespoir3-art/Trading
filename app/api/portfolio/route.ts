import { NextResponse } from "next/server";
import { cookies } from "next/headers";
export const runtime = "nodejs";
export async function GET(request: Request) {
  const engine = new URL(request.url).searchParams.get("engineId");
  if (engine !== "DERIV" && engine !== "QUANT_1") return NextResponse.json({ error: "Moteur invalide." }, { status: 400 });
  const access = (await cookies()).get("trading_access_token")?.value;
  if (!access) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return NextResponse.json({ error: "Service de portefeuille non configuré." }, { status: 503 });
  const response = await fetch(url + "/rest/v1/rpc/get_public_virtual_portfolio", { method: "POST", headers: { apikey: key, Authorization: "Bearer " + access, "Content-Type": "application/json" }, body: JSON.stringify({ p_engine_id: engine }), cache: "no-store" });
  if (response.status === 401 || response.status === 403) return NextResponse.json({ error: "Accès au portefeuille refusé." }, { status: 403 });
  if (!response.ok) return NextResponse.json({ error: "Lecture du portefeuille indisponible." }, { status: 502 });
  const data = await response.json();
  if (!data?.portfolio) return NextResponse.json({ error: "Ce compte n'est pas autorisé à consulter ce portefeuille." }, { status: 403 });
  return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
