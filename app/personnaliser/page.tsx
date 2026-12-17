// page.tsx — la page « Personnaliser mon espace » (adresse : /personnaliser)
import type { Metadata } from "next";
import Personnaliser from "@/components/Personnaliser";

export const metadata: Metadata = {
  title: "Personnaliser mon espace — Ossature",
  description: "Choisissez un thème, vos couleurs et la disposition de l'atelier.",
};

export default function Page() {
  return <Personnaliser />;
}
