// layout.tsx — le « cadre » HTML commun à toutes les pages
import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ossature — atelier d'architecture piloté par l'IA",
  description: "Concevez un bâtiment en 2D et 3D, à la main ou en le décrivant à l'IA. Export IFC, façades et coupes.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
