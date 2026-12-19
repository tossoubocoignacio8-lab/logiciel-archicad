/**
 * notice.ts — NOTICE DESCRIPTIVE
 * ==============================
 * `noticeParDefaut` rédige une notice sobre EN CODE, à partir du modèle (aucune IA).
 * `resumePourNotice` prépare le résumé envoyé à l'IA quand l'utilisateur demande
 * une notice rédigée (une seule requête, côté serveur). Le texte reste ensuite modifiable.
 * Convention : une ligne qui commence par « # » est un titre de section.
 */

import { fcfa, fmt } from "./dessin";
import { libelleToiture } from "./toiture";
import { materiauStructure, nomMateriau } from "./analyse";
import { trouverSol } from "../catalogue";
import type { Contexte } from "./contexte";

export function noticeParDefaut(ctx: Contexte): string {
  const { a, toit, st, ass, metre } = ctx;
  const S = metre.surfaces;
  const mur = a.projet.murs.find((m) => a.exterieurs.has(m.id));
  const matMur = mur ? nomMateriau(materiauStructure(mur)).toLowerCase() : "maçonnerie";
  const sols = [...new Set(a.pieces.map((p) => trouverSol(p.piece.materiauSol)?.nom ?? p.piece.materiauSol))].join(", ");
  const fen = [...new Set(a.groupes.filter((g) => g.genre === "fenetre").map((g) => g.materiau.toLowerCase()))].join(", ") || "aluminium";
  const pieces = a.pieces.map((p) => `${p.piece.nom} (${fmt(p.surfaceUtile)} m²)`).join(", ");
  const l: string[] = [];
  l.push(`# 1. Présentation du projet`);
  l.push(`Le projet « ${ctx.infos.projet} » est une construction de plain-pied à usage d'habitation, d'une surface habitable de ${fmt(S.sh)} m² et d'une surface de plancher de ${fmt(S.sdp)} m², pour une emprise au sol de ${fmt(S.emprise)} m². Maître d'ouvrage : ${ctx.infos.maitreOuvrage}. Adresse : ${ctx.infos.adresse}.`);
  l.push(`Il comprend ${a.pieces.length} pièces : ${pieces}.`);
  l.push("");
  l.push(`# 2. Terrassements et fondations`);
  l.push(`Décapage de la terre végétale, fouilles en rigole jusqu'à ${fmt(st.profondeur)} m sous le terrain naturel. Fondations par semelles filantes en béton armé ${st.beton} sous les murs (largeurs de ${fmt(Math.min(...st.semelles.map((s) => s.largeur)))} à ${fmt(Math.max(...st.semelles.map((s) => s.largeur)))} m) et semelles isolées sous les poteaux, sur béton de propreté. Contrainte du sol retenue : ${fmt(st.sigma / 100)} bar (${st.sourceSigma}). Soubassement en agglos pleins et longrine en béton armé.`);
  l.push("");
  l.push(`# 3. Gros œuvre`);
  l.push(`Murs porteurs en ${matMur} de ${mur ? Math.round(mur.epaisseur * 100) : 20} cm enduits sur les deux faces, cloisons intérieures en agglos de 10 cm. Poteaux (chaînages verticaux) aux angles et jonctions, chaînage haut en béton armé sur les murs porteurs, linteaux au-dessus des ouvertures. Dallage en béton de ${Math.round(st.dallage * 100)} cm sur hérisson de 15 cm et film polyane. Hauteur sous plafond : ${fmt(a.alti.hsp)} m.`);
  l.push("");
  l.push(`# 4. Toiture`);
  l.push(`${libelleToiture(toit)}. ${toit.type === "terrasse" ? "Étanchéité multicouche avec relevés sur acrotère, évacuation des eaux pluviales par descentes en PVC." : "Gouttières et descentes d'eaux pluviales en PVC, faux plafond dans toutes les pièces."} Surface de toiture : ${fmt(toit.surfaceRampant, 1)} m².`);
  l.push("");
  l.push(`# 5. Menuiseries`);
  l.push(`${a.groupes.filter((g) => g.genre === "porte").reduce((s, g) => s + g.quantite, 0)} portes et ${a.groupes.filter((g) => g.genre === "fenetre").reduce((s, g) => s + g.quantite, 0)} fenêtres ou baies (voir le tableau des menuiseries). Menuiseries extérieures en ${fen}, portes intérieures isoplanes, porte d'entrée pleine sécurisée.`);
  l.push("");
  l.push(`# 6. Électricité`);
  l.push(`Installation encastrée conforme à la norme en vigueur : tableau électrique avec disjoncteur général et différentiels 30 mA, mise à la terre, ${ctx.elec.resume.pl + ctx.elec.resume.applique} points lumineux, ${ctx.elec.resume.prise} prises de courant, ${ctx.elec.resume["prise-spe"]} prises spécialisées et ${ctx.elec.resume.clim} alimentations de climatiseur.`);
  l.push("");
  l.push(`# 7. Plomberie et assainissement`);
  l.push(`Alimentation depuis le compteur en limite de propriété, distribution en tube PER depuis une nourrice, eau chaude par chauffe-eau électrique. Évacuations séparées des eaux usées et des eaux vannes en PVC. ${ass.mode === "reseau" ? "Raccordement au réseau public d'assainissement." : `Fosse septique toutes eaux de ${ass.fosse?.volume ?? 3} m³ suivie ${ass.mode === "fosse-puisard" ? "d'un puisard" : "de tranchées d'épandage"}, regards de visite.`}`);
  l.push("");
  l.push(`# 8. Revêtements et finitions`);
  l.push(`Sols : ${sols}. Faïence murale dans les salles d'eau et WC (2,00 m) et en crédence de cuisine. Enduits au mortier de ciment, peinture intérieure et extérieure en deux couches.`);
  l.push("");
  l.push(`# 9. Estimation`);
  l.push(`Montant indicatif des travaux : ${fcfa(ctx.devis.totalGeneral)} FCFA hors taxes (imprévus de 10 % compris), sur la base de prix unitaires par défaut à mettre à jour.`);
  l.push("");
  l.push(`# 10. Réserves`);
  l.push("Notice établie automatiquement à partir du modèle de bâtiment. Les dispositions techniques sont indicatives et doivent être validées par un architecte et un ingénieur qualifiés, après étude de sol, avant toute exécution.");
  return l.join("\n");
}

/** Résumé du projet pour l'IA (rédaction de la notice) */
export function resumePourNotice(ctx: Contexte): string {
  return noticeParDefaut(ctx)
    .split("\n")
    .filter((l) => l.trim() && !/^# 10/.test(l))
    .join("\n");
}
