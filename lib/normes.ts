/**
 * normes.ts — NORMES, HYPOTHÈSES ET LIMITES DES CALCULS
 * =====================================================
 *
 * Lit l'inventaire catalogue/normes-hypotheses.json : pour chaque règle de calcul réellement appliquée par
 * Ossature, la valeur ou la formule, la référence dont elle s'inspire et son niveau de conformité.
 * Les valeurs entre accolades {groupe.cle} sont remplacées par celles des règles du projet (lib/regles) :
 * la planche « Normes, hypothèses et limites » affiche donc toujours ce que le code utilise vraiment.
 * Le fichier est modifiable (références béninoises à ajouter dans « references »).
 */

import { z } from "zod";
import brut from "../catalogue/normes-hypotheses.json";
import { regles } from "./regles";
import type { Projet } from "./modele/schema";

export const NIVEAUX_CONFORMITE = { appliquee: "Appliquée", simplifiee: "Simplifiée", indicative: "Valeur par défaut indicative" } as const;
export type Conformite = keyof typeof NIVEAUX_CONFORMITE;

const RegleSchema = z.object({
  id: z.string(),
  regle: z.string(),
  valeur: z.string(),
  references: z.array(z.string()).min(1),
  conformite: z.enum(["appliquee", "simplifiee", "indicative"]),
  limite: z.string().optional(),
});
const InventaireSchema = z.object({
  mentionFinale: z.string(),
  domaines: z.array(z.object({ id: z.string(), nom: z.string(), regles: z.array(RegleSchema) })),
});
export type RegleNorme = z.infer<typeof RegleSchema> & { domaine: string };

export const INVENTAIRE = InventaireSchema.parse(brut);
/** Mention de tête de la planche Normes (V1.7.1) : les références du Bénin restent à ajouter */
export const MENTION_REFERENCES = "Références françaises et européennes utilisées par défaut. Les règles applicables au Bénin restent à vérifier et à compléter.";
export const MENTION_NOTE_DE_CALCUL = INVENTAIRE.mentionFinale;

const nombre = (v: unknown) => (typeof v === "number" ? String(Math.round(v * 1000) / 1000).replace(".", ",") : typeof v === "boolean" ? (v ? "oui" : "non") : String(v));

/** Remplace {groupe.cle} (ou {groupe.cle.sous-cle}) par la valeur des règles du projet */
export function remplirValeur(texte: string, projet?: Pick<Projet, "regles"> | null): string {
  const R = regles(projet) as unknown as Record<string, unknown>;
  return texte.replace(/\{([a-zA-Z]+)\.([a-zA-Z]+)(?:\.([a-zA-Z-]+))?\}/g, (tout, g: string, c: string, s?: string) => {
    const grp = R[g] as Record<string, unknown> | undefined;
    let v = grp?.[c];
    if (s && v && typeof v === "object") v = (v as Record<string, unknown>)[s];
    return v === undefined ? tout : nombre(v);
  });
}

/** Toutes les règles, valeurs remplies */
export function inventaireNormes(projet?: Pick<Projet, "regles"> | null): RegleNorme[] {
  return INVENTAIRE.domaines.flatMap((d) => d.regles.map((r) => ({ ...r, domaine: d.nom, valeur: remplirValeur(r.valeur, projet) })));
}

/** Toutes les références citées (sans doublon), avec le niveau de conformité le plus fort qui s'y rapporte */
export function referencesCitees(projet?: Pick<Projet, "regles"> | null): { reference: string; conformites: Conformite[] }[] {
  const m = new Map<string, Set<Conformite>>();
  for (const r of inventaireNormes(projet)) for (const ref of r.references) m.set(ref, (m.get(ref) ?? new Set()).add(r.conformite));
  return [...m.entries()].map(([reference, c]) => ({ reference, conformites: [...c] }));
}
