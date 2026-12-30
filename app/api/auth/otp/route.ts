import { NextResponse } from "next/server";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    const { email } = await request.json();
    if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return NextResponse.json({ error: "Adresse e-mail invalide." }, { status: 400 });
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return NextResponse.json({ error: "Authentification non configurée." }, { status: 503 });
    const response = await fetch(url + "/auth/v1/otp", { method: "POST", headers: { apikey: key, "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim().toLowerCase(), create_user: false }), cache: "no-store" });
    if (!response.ok) return NextResponse.json({ error: response.status === 400 || response.status === 422 ? "Compte non autorisé ou adresse non invitée." : "Envoi du code impossible pour le moment." }, { status: response.status === 429 ? 429 : 400 });
    return NextResponse.json({ ok: true });
  } catch { return NextResponse.json({ error: "Demande d'authentification invalide." }, { status: 400 }); }
}
