// Configuration de Next.js (le cadre de l'application web)
import type { NextConfig } from "next";

/**
 * En-têtes de sécurité de base, envoyés avec chaque page et chaque route.
 * (Vercel ajoute lui-même Strict-Transport-Security.) La politique de contenu ne restreint pas les scripts :
 * elle interdit seulement l'affichage d'Ossature dans le cadre d'un autre site, les plugins et la balise <base>.
 */
export const ENTETES_SECURITE = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
];

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:chemin*", headers: ENTETES_SECURITE }];
  },
};

export default config;
