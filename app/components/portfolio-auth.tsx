"use client";
import { FormEvent, ReactNode, useEffect, useState } from "react";
export default function PortfolioAuth({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<"checking"|"signed-out"|"ready">("checking");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let alive = true;
    fetch("/api/auth/session", { cache: "no-store" }).then(r => { if (alive) setStatus(r.ok ? "ready" : "signed-out"); }).catch(() => { if (alive) setStatus("signed-out"); });
    return () => { alive = false; };
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch(sent ? "/api/auth/verify" : "/api/auth/otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sent ? { email, token } : { email }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Authentification impossible.");
      if (sent) { setStatus("ready"); setToken(""); } else { setSent(true); setMessage("Code envoyé. Consulte ta boîte e-mail."); }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Erreur d'authentification."); }
    finally { setBusy(false); }
  }
  async function signOut() {
    await fetch("/api/auth/signout", { method: "POST" }).catch(() => undefined);
    setSent(false); setToken(""); setStatus("signed-out");
  }
  if (status === "checking") return <section className="pa-card" aria-live="polite">Vérification de la session privée…</section>;
  if (status === "ready") return <div className="pa-wrap"><div className="pa-session"><span>Session privée sécurisée</span><button type="button" onClick={signOut}>Déconnexion</button></div>{children}</div>;
  return <section className="pa-card"><small>ACCÈS PRIVÉ</small><h3>Connexion au portefeuille</h3><p>Utilise l'adresse e-mail du compte propriétaire invité dans Supabase. Aucun compte public ne peut être créé depuis cette page.</p><form onSubmit={submit}><label>Adresse e-mail<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} disabled={sent}/></label>{sent&&<label>Code reçu par e-mail<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,8}" required value={token} onChange={e=>setToken(e.target.value)} maxLength={8}/></label>}<button disabled={busy}>{busy?"Patiente…":sent?"Vérifier le code":"Recevoir un code"}</button>{sent&&<button type="button" className="secondary" onClick={()=>{setSent(false);setToken("");setMessage("");}}>Changer d'adresse</button>}</form>{message&&<p role="status">{message}</p>}</section>;
}
