/**
 * export-tableaux.ts — TABLEAUX DU DOSSIER EN CSV ET EN XLSX
 * ==========================================================
 * Surfaces, menuiseries, métré, devis (et les autres tableaux des planches).
 * - CSV : séparateur « ; » et virgule décimale (Excel en français), BOM UTF-8 pour les accents.
 * - XLSX : classeur écrit à la main (une feuille par tableau), zippé avec fflate.
 *   Les nombres écrits « 1 234,50 » sont convertis en vrais nombres pour que les formules fonctionnent.
 */

import { strToU8, zipSync } from "fflate";
import type { Planche, Tableau } from "./planche";

/** Tous les tableaux du dossier (sans doublons de nom) */
export function tableauxDuDossier(planches: Planche[]): Tableau[] {
  const vus = new Set<string>();
  const res: Tableau[] = [];
  for (const p of planches) {
    for (const t of p.tableaux) {
      if (vus.has(t.nom)) continue;
      vus.add(t.nom);
      res.push(t);
    }
  }
  return res;
}

const champCsv = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function tableauVersCSV(t: Tableau): string {
  return "\ufeff" + t.lignes.map((l) => l.map((c) => champCsv(c ?? "")).join(";")).join("\r\n") + "\r\n";
}

/** « 1 234,50 », « 12,3 m² », « 17 441 200 FCFA » → nombre ; sinon null */
export function nombreFrancais(v: string): number | null {
  const s = v.replace(/[\u00a0\u202f\u2009 ]/g, "").replace(/(m²|m³|m2|m3|ml|kg|FCFA|%|m|u)$/i, "");
  if (!/^-?\d+(,\d+)?$/.test(s)) return null;
  return Number(s.replace(",", "."));
}

const xml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colonne = (i: number) => {
  let s = "";
  i++;
  while (i > 0) {
    const r = (i - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
};

/** Nom de feuille Excel valide (31 caractères, sans : \ / ? * [ ]) */
const nomFeuille = (s: string, i: number, pris: Set<string>) => {
  let n = s.replace(/[:\\/?*[\]]/g, " ").slice(0, 28).trim() || `Feuille ${i + 1}`;
  while (pris.has(n.toLowerCase())) n = `${n.slice(0, 26)} ${i + 1}`;
  pris.add(n.toLowerCase());
  return n;
};

export function tableauxVersXLSX(tableaux: Tableau[]): Uint8Array {
  const pris = new Set<string>();
  const noms = tableaux.map((t, i) => nomFeuille(t.nom, i, pris));
  const feuilles = tableaux.map((t) => {
    const lignes = t.lignes
      .map((l, r) => {
        const cellules = l
          .map((v, c) => {
            const ref = `${colonne(c)}${r + 1}`;
            const nb = r > 0 ? nombreFrancais(v ?? "") : null;
            const style = r === 0 ? ' s="1"' : "";
            if (nb !== null) return `<c r="${ref}"${style}><v>${nb}</v></c>`;
            return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xml(v ?? "")}</t></is></c>`;
          })
          .join("");
        return `<row r="${r + 1}">${cellules}</row>`;
      })
      .join("");
    const nbCol = Math.max(1, ...t.lignes.map((l) => l.length));
    const largeurs = Array.from({ length: nbCol }, (_, c) => Math.min(60, Math.max(8, ...t.lignes.map((l) => (l[c] ?? "").length + 2))));
    const cols = `<cols>${largeurs.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`;
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols}<sheetData>${lignes}</sheetData></worksheet>`;
  });
  const fichiers: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${feuilles.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    ),
    "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${noms.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${feuilles.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${feuilles.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
    "xl/styles.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`,
    ),
  };
  feuilles.forEach((f, i) => (fichiers[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(f)));
  return zipSync(fichiers, { level: 6 });
}
