/**
 * aide-retouche.ts — repères calculés en code et joints aux demandes de retouche
 *
 * L'IA place mieux une fenêtre ou une porte si on lui dit, pour chaque pièce, quels murs la bordent
 * et sur quelle portion (en « position » le long du mur). Sans cela, elle doit refaire ce calcul
 * géométrique elle-même et se trompe parfois de pièce (essai en ligne du 19/12/2026 : fenêtre de la
 * « Chambre 2 » posée dans la pièce voisine).
 *
 * Exemple de ligne produite :
 *   « Chambre 2 » (piece-n1-3, R+1) : murs extérieurs n1-mur-10 (sud) de 3,72 à 7,08 ; cloisons n1-mur-14 de 0,12 à 4,08
 */

import type { Projet } from "../modele/schema";
import { longueurMur, pointDansPolygone } from "../modele/geometrie";

const f2 = (n: number) => n.toFixed(2);

/** Orientation de la face extérieure d'un mur (normale vers l'extérieur) */
function orientation(nx: number, ny: number): string {
  if (Math.abs(nx) >= Math.abs(ny)) return nx > 0 ? "est" : "ouest";
  return ny > 0 ? "nord" : "sud";
}

/** Pour chaque pièce : murs qui la bordent, portion le long du mur, extérieur ou non */
export function decrirePieces(projet: Projet): string {
  const lignes: string[] = [];
  const nomNiveau = (id: string) => projet.niveaux.find((n) => n.id === id)?.nom ?? id;
  for (const piece of projet.pieces) {
    const memesNiveau = projet.pieces.filter((p) => p.niveauId === piece.niveauId);
    const ext: string[] = [];
    const int: string[] = [];
    for (const m of projet.murs.filter((x) => x.niveauId === piece.niveauId)) {
      const L = longueurMur(m);
      if (L < 0.3) continue;
      const ux = (m.fin.x - m.debut.x) / L, uy = (m.fin.y - m.debut.y) / L;
      const nx = -uy, ny = ux; // normale à gauche
      const d = m.epaisseur / 2 + 0.15;
      let t0 = Infinity, t1 = -Infinity, cote = 0, exterieur = true;
      for (let t = 0.05; t < L - 0.04; t += 0.05) {
        const qx = m.debut.x + ux * t, qy = m.debut.y + uy * t;
        for (const s of [1, -1]) {
          const dedans = pointDansPolygone({ x: qx + nx * d * s, y: qy + ny * d * s }, piece.contour);
          if (!dedans) continue;
          t0 = Math.min(t0, t);
          t1 = Math.max(t1, t);
          cote = s;
          // de l'autre côté : une autre pièce du niveau → cloison
          const autre = { x: qx - nx * d * s, y: qy - ny * d * s };
          if (memesNiveau.some((p) => p.id !== piece.id && pointDansPolygone(autre, p.contour))) exterieur = false;
        }
      }
      if (!Number.isFinite(t0) || t1 - t0 < 0.3) continue;
      // ouvertures déjà présentes sur cette portion, et parties encore libres (10 cm de marge)
      const deja = [...projet.portes, ...projet.fenetres]
        .filter((o) => o.murId === m.id && o.position + o.largeur / 2 > t0 && o.position - o.largeur / 2 < t1)
        .map((o) => [o.position - o.largeur / 2, o.position + o.largeur / 2] as [number, number])
        .sort((a, b) => a[0] - b[0]);
      const libres: string[] = [];
      let x = t0 + 0.1;
      for (const [a, b] of [...deja, [t1 + 0.1, t1 + 0.1] as [number, number]]) {
        if (a - 0.1 - x >= 0.4) libres.push(`${f2(x)}–${f2(a - 0.1)}`);
        x = Math.max(x, b + 0.1);
      }
      const occupe = deja.length ? `, occupé ${deja.map(([a, b]) => `${f2(a)}–${f2(b)}`).join(" ")}, libre ${libres.join(" ") || "aucun"}` : "";
      const texte = `${m.id}${exterieur ? ` (${orientation(-nx * cote, -ny * cote)})` : ""} de ${f2(t0)} à ${f2(t1)}${occupe}`;
      (exterieur ? ext : int).push(texte);
    }
    lignes.push(`« ${piece.nom} » (${piece.id}, ${nomNiveau(piece.niveauId)}) : murs extérieurs ${ext.join(", ") || "aucun"} ; cloisons ${int.join(", ") || "aucune"}`);
  }
  return lignes.join("\n");
}
