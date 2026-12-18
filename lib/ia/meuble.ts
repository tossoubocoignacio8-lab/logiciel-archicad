/**
 * meuble.ts — LE GÉNÉRATEUR DE « MEUBLE SUR MESURE » (côté serveur uniquement)
 * =============================================================================
 *
 * L'utilisateur décrit un meuble en français (« banc en bois de 1,80 m avec dossier »).
 * L'IA renvoie un petit assemblage de boîtes et de cylindres (même format que
 * catalogue/formes.json), que l'on VÉRIFIE (Zod) avant de le renvoyer au navigateur.
 */

import "server-only";
import { z } from "zod";
import { appelerIA, ErreurIA } from "./fournisseur";
import { MeublePersoSchema, type MeublePerso } from "../modele/schema";

const CONSIGNE = `Tu es un designer de mobilier. On te décrit un meuble en français.
Tu le modélises par un assemblage SIMPLE de 1 à 25 solides, en mètres.
Repère : origine au centre du meuble au sol ; x vers la droite ; y vers le DOS du meuble (côté mur) ; z vers le haut.
Solides :
  boîte    : {"t":"b","c":[cx,cy,zBas],"d":[largeurX,profondeurY,hauteurZ],"col":"principal"}
  cylindre : {"t":"c","c":[cx,cy,zBas],"r":rayon,"h":hauteur,"col":"secondaire"}
col vaut "principal", "secondaire", "accent" ou une couleur "#RRGGBB".
Tous les solides tiennent dans la boîte largeur × profondeur × hauteur du meuble. Proportions réalistes.
Pas de marque ni de modèle commercial.
FORMAT : uniquement un objet JSON, sans texte autour :
{"nom":"Banc à dossier","categorie":"Mes meubles","largeur":1.8,"profondeur":0.5,"hauteur":0.85,"couleur":"#8a6a4a","solides":[...]}`;

/** Ramène un texte libre à un identifiant « perso-… » */
function identifiant(nom: string): string {
  const base = nom
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 30);
  return `perso-${base || "meuble"}-${Date.now().toString(36)}`;
}

export async function genererMeuble(description: string, dimensions?: { largeur?: number; profondeur?: number; hauteur?: number }): Promise<MeublePerso> {
  const dims = dimensions && Object.values(dimensions).some(Boolean)
    ? `\nDIMENSIONS SOUHAITÉES (m) : largeur ${dimensions.largeur ?? "libre"}, profondeur ${dimensions.profondeur ?? "libre"}, hauteur ${dimensions.hauteur ?? "libre"}.`
    : "";
  const texte = await appelerIA(CONSIGNE, `MEUBLE À CRÉER : ${description.trim()}${dims}`, Date.now() + 80_000, { rapide: true });
  let brut: Record<string, unknown>;
  try {
    const t = texte.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
    brut = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
  } catch {
    throw new ErreurIA("reponse_invalide", "meuble illisible");
  }
  const nom = typeof brut.nom === "string" && brut.nom.trim().length >= 2 ? brut.nom.trim().slice(0, 80) : description.trim().slice(0, 80);
  const lu = MeublePersoSchema.safeParse({ ...brut, nom, id: identifiant(nom), categorie: "Mes meubles", modele3d: undefined });
  if (!lu.success) throw new ErreurIA("reponse_invalide", `meuble invalide : ${lu.error.issues[0]?.message}`);
  // on recadre les solides dans la boîte du meuble (l'IA déborde parfois de quelques cm)
  const m = lu.data;
  const solides = m.solides.map((s) => {
    const [cx, cy, z] = s.c;
    const zz = Math.max(0, Math.min(z, m.hauteur - 0.005));
    const lim = (v: number, demi: number) => Math.max(-demi, Math.min(demi, v));
    return { ...s, c: [lim(cx, m.largeur / 2), lim(cy, m.profondeur / 2), zz] as [number, number, number] };
  });
  return { ...m, solides };
}
