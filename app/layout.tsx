import type { Metadata } from "next";
import "./globals.css";
import "./workspace-switcher.css";
import WorkspaceSwitcher from "./components/workspace-switcher";
export const metadata: Metadata = { title: "Deriv Intelligence", description: "Terminal d'analyse des marchés Deriv et espace de recherche quantitative.", robots: { index: false, follow: false } };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="fr"><body><WorkspaceSwitcher />{children}</body></html>; }
