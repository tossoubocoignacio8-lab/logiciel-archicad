// page.tsx — la page « État des IA » (adresse : /etat-ia)
import type { Metadata } from "next";
import EtatIA from "@/components/EtatIA";

export const metadata: Metadata = {
  title: "État des IA — Ossature",
  description: "Fournisseurs d'IA gratuits : actifs ou épuisés, dernière IA ayant répondu, consommation du jour.",
};

export default function Page() {
  return <EtatIA />;
}
