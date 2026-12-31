/**
 * planche — V1.10 : PLANCHE « COMPARAISON DES VARIANTES » (A3 paysage, PDF vectoriel)
 * ===================================================================================
 * Pour présenter les options à un client : une colonne par variante (plan de chaque niveau à la même
 * échelle, perspective 3D si elle a été capturée, points forts et points faibles), puis le tableau de
 * comparaison et la mention des prix (source et date). Même cadre et même cartouche que le dossier.
 */

import type { Projet } from "../modele/schema";
import { analyser, projetDuNiveau } from "../dossier/analyse";
import { dessinerPlanNiveau } from "../dossier/plan";
import { EP, Feuille } from "../dossier/dessin";
import { blocTexte, couperTexte } from "../dossier/contexte";
import { choisirEchelle, dateDuJour, dimensions, habiller, zoneUtile, type InfosCartouche, type Planche } from "../dossier/planche";
import { dossierVersPDF } from "../dossier/export-pdf";
import { appreciations, indicateurs, mentionPrix, tableauComparaison, type Variante } from ".";
import { DossierSchema } from "../modele/schema";

export type OptionsPlancheVariantes = { images?: Record<string, string>; infos?: Partial<InfosCartouche> };

/** Boîte de l'emprise d'un projet (tous niveaux) */
function boite(p: Projet) {
  const xs = p.murs.flatMap((m) => [m.debut.x, m.fin.x]), ys = p.murs.flatMap((m) => [m.debut.y, m.fin.y]);
  return { min: { x: Math.min(...xs) - 0.3, y: Math.min(...ys) - 0.3 }, max: { x: Math.max(...xs) + 0.3, y: Math.max(...ys) + 0.3 } };
}

export function plancheComparaison(variantes: Variante[], courant: Pick<Projet, "nom" | "dossier" | "terrain">, o: OptionsPlancheVariantes = {}): Planche {
  const format = "A3" as const, orientation = "paysage" as const;
  const [W, H] = dimensions(format, orientation);
  const zone = zoneUtile(format, orientation, false);
  const f = new Feuille();
  const liste = variantes.slice(0, 4).map((v) => ({ v, nom: v.nom.replace(/^.* — /, ""), ind: indicateurs(v.projet) }));
  const app = appreciations(liste.map((x) => ({ famille: x.v.famille, ind: x.ind })));
  const n = Math.max(1, liste.length);
  const gouttiere = 6;
  const cw = (zone.w - (n - 1) * gouttiere) / n;
  // hauteurs : tableau en bas, colonnes au-dessus
  const lignes = tableauComparaison(liste.map((x) => ({ nom: x.nom, ind: x.ind })));
  const hT = 1.9, HT = hT * 2.1;
  const hauteurTableau = lignes.length * HT + 12;
  const yTableau = zone.y + zone.h - hauteurTableau;
  const aImages = liste.some((x) => o.images?.[x.v.id]);
  const hTexte = 30;
  const hImage = aImages ? 42 : 0;
  const hPlan = yTableau - zone.y - 10 - hImage - hTexte - 6;
  // une seule échelle pour toutes les variantes (comparaison honnête) ; les niveaux côte à côte
  const candidats = [100, 150, 200, 250, 300, 400, 500];
  let echelle = 500;
  for (const e of candidats) {
    const ok = liste.every(({ v }) => {
      const b = boite(v.projet);
      const nv = Math.max(1, v.projet.niveaux.filter((x) => x.type !== "terrasse").length);
      return choisirEchelle((b.max.x - b.min.x) * nv + (nv - 1) * 2, b.max.y - b.min.y, { x: 0, y: 0, w: cw - 4, h: hPlan - 8 }, [e]) !== null;
    });
    if (ok) {
      echelle = e;
      break;
    }
  }
  liste.forEach(({ v, nom }, i) => {
    const x0 = zone.x + i * (cw + gouttiere);
    let y = zone.y;
    // titre de la variante
    f.rectP(x0, y, cw, 7, "cartouche", EP.fin, { fond: v.favori ? "#fff4d6" : "#eef1f4" });
    f.texteP(x0 + 2, y + 5, `${String.fromCharCode(65 + i)}. ${nom}${v.favori ? "  ★ favori" : ""}`, 2.8, { gras: true });
    y += 9;
    // plans des niveaux, côte à côte, à la même échelle
    const a = analyser(v.projet);
    const b = boite(v.projet);
    const niveaux = v.projet.niveaux.filter((x) => x.type !== "terrasse");
    const k = 1000 / echelle;
    const largeurNiv = (b.max.x - b.min.x) * k;
    const total = largeurNiv * niveaux.length + (niveaux.length - 1) * 2 * k;
    let xn = x0 + (cw - total) / 2;
    for (const niv of niveaux) {
      const g = new Feuille();
      g.vue = { echelle, ox: xn - b.min.x * k, oy: y + 4 + (hPlan - 8) / 2 + ((b.min.y + b.max.y) / 2) * k };
      dessinerPlanNiveau(g, projetDuNiveau(a.projet, niv.id), a, { cotes: "aucune", pieces: "nom", alleges: false, prefixe: `var-${i}-${niv.id}-` });
      f.prims.push(...g.prims.map((p) => (p.t === "txt" ? { ...p, h: Math.min(p.h, 1.7) } : p)));
      if (niveaux.length > 1) f.texteP(xn + largeurNiv / 2, y + hPlan - 1, niv.nom, 2, { ali: "c", col: "#5f6b76" });
      xn += largeurNiv + 2 * k;
    }
    f.rectP(x0, y, cw, hPlan, "cadre", EP.tresFin);
    y += hPlan + 2;
    // perspective 3D (capturée dans le navigateur)
    if (hImage) {
      const img = o.images?.[v.id];
      if (img) f.prims.push({ t: "img", x: x0, y, w: cw, h: hImage, data: img, c: "images" });
      else f.rectP(x0, y, cw, hImage, "images", EP.fin, { fond: "#f1f3f5", st: "tirets" });
      f.rectP(x0, y, cw, hImage, "cadre", EP.tresFin);
      y += hImage + 2;
    }
    // points forts / points faibles
    const ap = app[i];
    let yy = y + 3;
    for (const t of ap.forts) yy += blocTexte(f, x0, yy, cw, `+ ${t}`, 2.0, { col: "#1b6e3a" }) + 0.6;
    for (const t of ap.faibles) yy += blocTexte(f, x0, yy, cw, `− ${t}`, 2.0, { col: "#a3361f" }) + 0.6;
  });
  // tableau de comparaison
  const l0 = 48;
  const lc = (zone.w - l0) / n;
  f.tableauP(zone.x, yTableau, [l0, ...liste.map(() => lc)], [["", ...liste.map((x, i) => `${String.fromCharCode(65 + i)}. ${x.nom}`)], ...lignes.slice(1)], { h: hT });
  const mention = mentionPrix(liste.map((x) => x.ind));
  const ml = couperTexte(mention, zone.w, 1.9);
  ml.forEach((s, k) => f.texteP(zone.x, yTableau + lignes.length * HT + 4 + k * 3, s, 1.9, { col: "#5f6b76" }));
  f.texteP(zone.x + zone.w, zone.y + zone.h - 1, `Plans à l'échelle 1/${echelle} (toutes les variantes à la même échelle)`, 1.9, { ali: "d", col: "#5f6b76" });

  const r = DossierSchema.parse(courant.dossier ?? {});
  const infos: InfosCartouche = {
    projet: courant.nom,
    maitreOuvrage: r.maitreOuvrage || "à compléter",
    adresse: r.adresseChantier || [courant.terrain?.adresse, courant.terrain?.ville].filter(Boolean).join(", ") || "à compléter",
    auteur: r.auteur || "à compléter",
    indice: r.indice || "A",
    date: dateDuJour(),
    ...o.infos,
  };
  const planche: Planche = { id: "comparaison-variantes", numero: "VAR", titre: "Comparaison des variantes", categorie: "documents", format, orientation, largeur: W, hauteur: H, echelle, indicatif: false, prims: [], zone, tableaux: [{ nom: "comparaison-variantes", lignes }], remarques: [] };
  habiller(f, planche, infos, 1, 1);
  planche.prims = f.prims;
  return planche;
}

/** PDF de la planche (octets) */
export function comparaisonVersPDF(variantes: Variante[], courant: Pick<Projet, "nom" | "dossier" | "terrain">, o: OptionsPlancheVariantes = {}): Uint8Array {
  return dossierVersPDF([plancheComparaison(variantes, courant, o)], `Comparaison des variantes — ${courant.nom}`);
}
