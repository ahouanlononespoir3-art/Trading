import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "Deriv Intelligence", description: "Espace personnel d’analyse des indices synthétiques Deriv.", robots: { index: false, follow: false } };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="fr"><body>{children}</body></html>; }
