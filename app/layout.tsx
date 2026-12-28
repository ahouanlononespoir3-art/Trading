import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Deriv Intelligence",
  description: "Espace personnel d'analyse des indices synthétiques Deriv.",
  robots: { index: false, follow: false },
  openGraph: {
    title: "Deriv Intelligence",
    description: "Tableau de bord personnel d'analyse des indices synthétiques Deriv.",
    url: "https://deriv-intelligence-trading.vercel.app",
    siteName: "Deriv Intelligence",
    locale: "fr_FR",
    type: "website",
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
  },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
