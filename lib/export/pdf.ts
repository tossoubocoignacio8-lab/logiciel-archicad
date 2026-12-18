/**
 * export/pdf.ts — UN PDF SIMPLE ÉCRIT À LA MAIN (sans bibliothèque)
 * =================================================================
 * Sert à exporter une réponse de l'assistant génie civil en « note ».
 * Police Helvetica (incluse dans tous les lecteurs PDF), encodage WinAnsi
 * (accents français pris en charge), format A4, plusieurs pages si besoin.
 */

// Caractères hors Latin-1 présents dans WinAnsi (Windows-1252)
const CP1252: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‰": 0x89, "Œ": 0x8c, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94,
  "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99, "œ": 0x9c, "Ÿ": 0x9f,
};

/** Remplace ce que la police standard ne sait pas afficher */
function nettoyer(t: string): string {
  return t
    .replace(/[≤]/g, "<=")
    .replace(/[≥]/g, ">=")
    .replace(/[≈]/g, "~")
    .replace(/[×]/g, "x")
    .replace(/[²]/g, "²")
    .replace(/[\u2009\u202f\u00a0]/g, " ")
    .replace(/[^\x20-\xff€‚„…‰Œ‘’“”•–—™œŸ\n]/g, "?");
}

/** Largeur approximative d'un texte en Helvetica (en unités de 1/1000 de la taille) */
function largeur(t: string): number {
  let w = 0;
  for (const c of t) w += /[il.,;:'|!]/.test(c) ? 280 : /[mwMW@]/.test(c) ? 830 : /[A-Z]/.test(c) ? 660 : c === " " ? 278 : 540;
  return w;
}

/** Coupe un paragraphe en lignes d'au plus `max` points de large */
function couper(t: string, taille: number, max: number): string[] {
  const lignes: string[] = [];
  let ligne = "";
  for (const mot of t.split(/ +/)) {
    const essai = ligne ? `${ligne} ${mot}` : mot;
    if ((largeur(essai) * taille) / 1000 > max && ligne) {
      lignes.push(ligne);
      ligne = mot;
    } else ligne = essai;
  }
  lignes.push(ligne);
  return lignes;
}

const echapperPDF = (t: string) => t.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

export type BlocPDF = { texte: string; gras?: boolean; taille?: number; espaceAvant?: number };

/**
 * Crée un PDF A4 à partir de blocs de texte.
 * Renvoie les octets du fichier (à télécharger avec un Blob « application/pdf »).
 */
export function creerPDF(titre: string, blocs: BlocPDF[], piedDePage = ""): Uint8Array {
  const L = 595.28;
  const H = 841.89;
  const marge = 56;
  const pages: string[][] = [[]];
  let y = H - marge;
  const nouvellePage = () => {
    pages.push([]);
    y = H - marge;
  };
  const ecrire = (texte: string, taille: number, gras: boolean) => {
    if (y < marge + 30) nouvellePage();
    pages[pages.length - 1].push(`BT /${gras ? "F2" : "F1"} ${taille} Tf ${marge} ${y.toFixed(1)} Td (${echapperPDF(texte)}) Tj ET`);
    y -= taille * 1.35;
  };
  for (const b of [{ texte: titre, gras: true, taille: 16, espaceAvant: 0 }, ...blocs]) {
    const taille = b.taille ?? 10.5;
    y -= b.espaceAvant ?? 4;
    for (const para of nettoyer(b.texte).split("\n")) {
      if (!para.trim()) {
        y -= taille * 0.6;
        continue;
      }
      for (const ligne of couper(para, taille, L - 2 * marge)) ecrire(ligne, taille, Boolean(b.gras));
    }
  }
  // pied de page sur chaque page
  pages.forEach((contenu, i) => {
    const pied = nettoyer(`${piedDePage}${piedDePage ? " — " : ""}page ${i + 1} / ${pages.length}`);
    contenu.push(`BT /F1 8 Tf ${marge} 30 Td (${echapperPDF(pied)}) Tj ET`);
  });

  // Assemblage des objets PDF
  const objets: string[] = [];
  const n = pages.length;
  objets[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objets[2] = `<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ")}] /Count ${n} >>`;
  objets[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objets[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  pages.forEach((contenu, i) => {
    const flux = contenu.join("\n");
    objets[5 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${L} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`;
    objets[6 + i * 2] = `<< /Length ${octets(flux).length} >>\nstream\n${flux}\nendstream`;
  });
  let sortie = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const positions: number[] = [];
  for (let i = 1; i < objets.length; i++) {
    positions[i] = octets(sortie).length;
    sortie += `${i} 0 obj\n${objets[i]}\nendobj\n`;
  }
  const xref = octets(sortie).length;
  sortie += `xref\n0 ${objets.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objets.length; i++) sortie += `${String(positions[i]).padStart(10, "0")} 00000 n \n`;
  sortie += `trailer\n<< /Size ${objets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return octets(sortie);
}

/** Texte → octets Windows-1252 */
function octets(t: string): Uint8Array {
  const res = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    const code = c.charCodeAt(0);
    res[i] = code < 256 ? code : CP1252[c] ?? 63;
  }
  return res;
}
