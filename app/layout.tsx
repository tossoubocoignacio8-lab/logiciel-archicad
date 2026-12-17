// layout.tsx — le « cadre » HTML commun à toutes les pages
import type { Metadata, Viewport } from "next";
import { SCRIPT_ANTI_FLASH } from "@/lib/espace/themes";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ossature — atelier d'architecture piloté par l'IA",
  description: "Concevez un bâtiment en 2D et 3D, à la main ou en le décrivant à l'IA. Bibliothèques d'éléments, export IFC, façades et coupes.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning : le petit script ci-dessous ajoute le thème à <html> avant React
    <html lang="fr" suppressHydrationWarning>
      <head>
        {/* Applique le thème sauvegardé AVANT l'affichage (pas de « flash » de couleurs) */}
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_ANTI_FLASH }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
