/**
 * ifc.ts — EXPORT DU PROJET AU FORMAT IFC (IFC4)
 * ==============================================
 *
 * L'IFC est le format d'échange standard du BIM : le fichier produit ici
 * s'ouvre dans les logiciels de BIM professionnels et dans les visionneuses IFC.
 *
 * Un fichier IFC est un simple fichier TEXTE (format « STEP ») : une liste
 * de lignes numérotées « #12=IFCWALL(...); » qui se font référence entre elles.
 * On l'écrit donc directement en TypeScript, sans bibliothèque : ça fonctionne
 * dans le navigateur, hors ligne, et sur Vercel.
 *
 * Contenu exporté : projet, terrain, bâtiment, niveau, murs (percés par leurs
 * ouvertures), portes, fenêtres, dalles, pièces (IfcSpace), matériaux et
 * quelques propriétés (longueur, surface...).
 */

import type { Projet } from "../modele/schema";
import { directionMur, longueurMur, surfacePolygone } from "../modele/geometrie";

// ---------------------------------------------------------------------------
// Petits outils d'écriture STEP
// ---------------------------------------------------------------------------

/** Écrit un nombre réel au format STEP (toujours avec un point : « 5. », « 2.7 ») */
function reel(v: number): string {
  const s = Number(v.toFixed(6)).toString();
  if (s === "-0") return "0.";
  return s.includes(".") ? s : `${s}.`;
}

/** Écrit un texte au format STEP (les accents sont codés : é → \X2\00E9\X0\) */
function texte(t: string): string {
  let res = "";
  for (const c of t) {
    const code = c.codePointAt(0)!;
    if (c === "'") res += "''";
    else if (c === "\\") res += "\\\\";
    else if (code >= 32 && code < 127) res += c;
    else if (code <= 0xffff) res += `\\X2\\${code.toString(16).toUpperCase().padStart(4, "0")}\\X0\\`;
    // les caractères hors du plan de base (émojis...) sont ignorés
  }
  return `'${res}'`;
}

/** Identifiant global IFC : 22 caractères dans un alphabet de 64 signes */
const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";
function guid(): string {
  let g = "0123"[Math.floor(Math.random() * 4)];
  for (let i = 0; i < 21; i++) g += ALPHABET[Math.floor(Math.random() * 64)];
  return `'${g}'`;
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export function genererIFC(projet: Projet): string {
  const lignes: string[] = [];
  let compteur = 0;
  /** Ajoute une entité et renvoie sa référence « #n » */
  const ajouter = (entite: string): string => {
    compteur++;
    lignes.push(`#${compteur}=${entite};`);
    return `#${compteur}`;
  };
  const liste = (refs: string[]) => `(${refs.join(",")})`;

  // Points, directions et repères (réutilisables)
  const point3 = (x: number, y: number, z: number) => ajouter(`IFCCARTESIANPOINT((${reel(x)},${reel(y)},${reel(z)}))`);
  const point2 = (x: number, y: number) => ajouter(`IFCCARTESIANPOINT((${reel(x)},${reel(y)}))`);
  const dirZ = ajouter("IFCDIRECTION((0.,0.,1.))");
  const dirX = ajouter("IFCDIRECTION((1.,0.,0.))");
  const origine = point3(0, 0, 0);
  const repereOrigine = ajouter(`IFCAXIS2PLACEMENT3D(${origine},${dirZ},${dirX})`);

  /** Repère local : origine (x,y,z) et axe X orienté selon (dx,dy) */
  const repere = (x: number, y: number, z: number, dx = 1, dy = 0) => {
    const dir = dx === 1 && dy === 0 ? dirX : ajouter(`IFCDIRECTION((${reel(dx)},${reel(dy)},0.))`);
    return ajouter(`IFCAXIS2PLACEMENT3D(${point3(x, y, z)},${dirZ},${dir})`);
  };
  const placement = (parent: string | null, rep: string) => ajouter(`IFCLOCALPLACEMENT(${parent ?? "$"},${rep})`);

  // Unités : mètres, m², m³, radians
  const unites = ajouter(
    `IFCUNITASSIGNMENT((${[
      ajouter("IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)"),
      ajouter("IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)"),
      ajouter("IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)"),
      ajouter("IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)"),
    ].join(",")}))`,
  );

  // Contexte de représentation 3D
  const contexte = ajouter(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${repereOrigine},$)`);
  const corps = ajouter(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${contexte},$,.MODEL_VIEW.,$)`);

  // Hiérarchie spatiale : Projet > Terrain > Bâtiment > Niveau
  const ifcProjet = ajouter(`IFCPROJECT(${guid()},$,${texte(projet.nom)},$,$,$,$,(${contexte}),${unites})`);
  const plTerrain = placement(null, repereOrigine);
  const terrain = ajouter(`IFCSITE(${guid()},$,'Terrain',$,$,${plTerrain},$,$,.ELEMENT.,$,$,$,$,$)`);
  const plBatiment = placement(plTerrain, repereOrigine);
  const batiment = ajouter(`IFCBUILDING(${guid()},$,${texte(projet.nom)},$,$,${plBatiment},$,$,.ELEMENT.,$,$,$)`);
  ajouter(`IFCRELAGGREGATES(${guid()},$,$,$,${ifcProjet},(${terrain}))`);
  ajouter(`IFCRELAGGREGATES(${guid()},$,$,$,${terrain},(${batiment}))`);

  /** Forme extrudée : un profil 2D « monté » verticalement sur `hauteur` mètres */
  const extrusion = (profil: string, hauteur: number, decalageZ = 0) => {
    const pos = decalageZ ? repere(0, 0, decalageZ) : repereOrigine;
    const solide = ajouter(`IFCEXTRUDEDAREASOLID(${profil},${pos},${dirZ},${reel(hauteur)})`);
    const rep = ajouter(`IFCSHAPEREPRESENTATION(${corps},'Body','SweptSolid',(${solide}))`);
    return ajouter(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep}))`);
  };
  /** Profil rectangulaire centré en (cx, cy) */
  const rectangle = (cx: number, cy: number, lx: number, ly: number) => {
    const pos = ajouter(`IFCAXIS2PLACEMENT2D(${point2(cx, cy)},$)`);
    return ajouter(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${pos},${reel(lx)},${reel(ly)})`);
  };
  /** Profil polygonal quelconque */
  const polygone = (pts: { x: number; y: number }[]) => {
    const refs = pts.map((p) => point2(p.x, p.y));
    const poly = ajouter(`IFCPOLYLINE(${liste([...refs, refs[0]])})`);
    return ajouter(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${poly})`);
  };

  // Matériaux (un par nom) et propriétés
  const materiaux = new Map<string, string[]>(); // nom → éléments
  const lierMateriau = (nom: string, el: string) => materiaux.set(nom, [...(materiaux.get(nom) ?? []), el]);
  const proprietes = (el: string, nomPset: string, valeurs: [string, string][]) => {
    const props = valeurs.map(([nom, valeur]) => ajouter(`IFCPROPERTYSINGLEVALUE(${texte(nom)},$,${valeur},$)`));
    const pset = ajouter(`IFCPROPERTYSET(${guid()},$,${texte(nomPset)},$,${liste(props)})`);
    ajouter(`IFCRELDEFINESBYPROPERTIES(${guid()},$,$,$,(${el}),${pset})`);
  };
  const longueurIFC = (v: number) => `IFCLENGTHMEASURE(${reel(v)})`;
  const surfaceIFC = (v: number) => `IFCAREAMEASURE(${reel(v)})`;

  // Un niveau IFC par niveau du projet
  const niveauxIFC: string[] = [];
  for (const niveau of projet.niveaux) {
    const plNiveau = placement(plBatiment, repere(0, 0, niveau.altitude));
    const ifcNiveau = ajouter(
      `IFCBUILDINGSTOREY(${guid()},$,${texte(niveau.nom)},$,$,${plNiveau},$,$,.ELEMENT.,${reel(niveau.altitude)})`,
    );
    niveauxIFC.push(ifcNiveau);
    const contenus: string[] = [];
    const espaces: string[] = [];

    // --- Murs, ouvertures, portes, fenêtres
    for (const mur of projet.murs.filter((m) => m.niveauId === niveau.id)) {
      const L = longueurMur(mur);
      const u = directionMur(mur);
      const plMur = placement(plNiveau, repere(mur.debut.x, mur.debut.y, 0, u.x, u.y));
      // Le mur est prolongé d'une demi-épaisseur à chaque bout (angles fermés)
      const forme = extrusion(rectangle(L / 2, 0, L + mur.epaisseur, mur.epaisseur), mur.hauteur);
      const ifcMur = ajouter(`IFCWALL(${guid()},$,${texte(`Mur ${mur.id}`)},$,$,${plMur},${forme},${texte(mur.id)},.STANDARD.)`);
      contenus.push(ifcMur);
      lierMateriau(mur.materiau, ifcMur);
      proprietes(ifcMur, "Dimensions", [
        ["Longueur", longueurIFC(L)],
        ["Epaisseur", longueurIFC(mur.epaisseur)],
        ["Hauteur", longueurIFC(mur.hauteur)],
      ]);

      const ouvertures = [
        ...projet.portes.filter((o) => o.murId === mur.id).map((o) => ({ ...o, porte: true })),
        ...projet.fenetres.filter((o) => o.murId === mur.id).map((o) => ({ ...o, porte: false })),
      ];
      for (const o of ouvertures) {
        // Le trou : une boîte un peu plus épaisse que le mur
        const plTrou = placement(plMur, repere(o.position, 0, o.allege));
        const formeTrou = extrusion(rectangle(0, 0, o.largeur, mur.epaisseur + 0.1), o.hauteur);
        const trou = ajouter(`IFCOPENINGELEMENT(${guid()},$,'Ouverture',$,$,${plTrou},${formeTrou},$,.OPENING.)`);
        ajouter(`IFCRELVOIDSELEMENT(${guid()},$,$,$,${ifcMur},${trou})`);

        // La menuiserie (porte ou fenêtre) : un panneau dans le trou
        const plMenuiserie = placement(plTrou, repereOrigine);
        const epaisseurPanneau = o.porte ? 0.05 : 0.08;
        const formeMenuiserie = extrusion(rectangle(0, 0, o.largeur, epaisseurPanneau), o.hauteur);
        const nom = texte(`${o.porte ? "Porte" : "Fenêtre"} ${o.id}`);
        const menuiserie = o.porte
          ? ajouter(
              `IFCDOOR(${guid()},$,${nom},$,$,${plMenuiserie},${formeMenuiserie},${texte(o.id)},${reel(o.hauteur)},${reel(o.largeur)},.DOOR.,.SINGLE_SWING_LEFT.,$)`,
            )
          : ajouter(
              `IFCWINDOW(${guid()},$,${nom},$,$,${plMenuiserie},${formeMenuiserie},${texte(o.id)},${reel(o.hauteur)},${reel(o.largeur)},.WINDOW.,.SINGLE_PANEL.,$)`,
            );
        ajouter(`IFCRELFILLSELEMENT(${guid()},$,$,$,${trou},${menuiserie})`);
        contenus.push(menuiserie);
        lierMateriau(o.materiau, menuiserie);
        proprietes(menuiserie, "Dimensions", [
          ["Largeur", longueurIFC(o.largeur)],
          ["Hauteur", longueurIFC(o.hauteur)],
          ["Allege", longueurIFC(o.allege)],
        ]);
      }
    }

    // --- Dalles (le dessus de la dalle est au niveau 0 du niveau)
    for (const d of projet.dalles.filter((x) => x.niveauId === niveau.id)) {
      const plDalle = placement(plNiveau, repere(0, 0, -d.epaisseur));
      const forme = extrusion(polygone(d.contour), d.epaisseur);
      const dalle = ajouter(`IFCSLAB(${guid()},$,${texte(`Dalle ${d.id}`)},$,$,${plDalle},${forme},${texte(d.id)},.FLOOR.)`);
      contenus.push(dalle);
      lierMateriau(d.materiau, dalle);
      proprietes(dalle, "Dimensions", [
        ["Epaisseur", longueurIFC(d.epaisseur)],
        ["Surface", surfaceIFC(surfacePolygone(d.contour))],
      ]);
    }

    // --- Pièces (IfcSpace : volume de la pièce, du sol au plafond)
    for (const p of projet.pieces.filter((x) => x.niveauId === niveau.id)) {
      const plPiece = placement(plNiveau, repereOrigine);
      const forme = extrusion(polygone(p.contour), niveau.hauteur);
      const espace = ajouter(
        `IFCSPACE(${guid()},$,${texte(p.nom)},$,$,${plPiece},${forme},${texte(p.nom)},.ELEMENT.,.INTERNAL.,$)`,
      );
      espaces.push(espace);
      proprietes(espace, "Pset_SpaceCommon", [
        ["Reference", `IFCIDENTIFIER(${texte(p.id)})`],
        ["NetPlannedArea", surfaceIFC(surfacePolygone(p.contour))],
      ]);
      proprietes(espace, "Revetements", [["Sol", `IFCLABEL(${texte(p.materiauSol)})`]]);
    }

    if (contenus.length) {
      ajouter(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${guid()},$,$,$,${liste(contenus)},${ifcNiveau})`);
    }
    if (espaces.length) ajouter(`IFCRELAGGREGATES(${guid()},$,$,$,${ifcNiveau},${liste(espaces)})`);
  }
  ajouter(`IFCRELAGGREGATES(${guid()},$,$,$,${batiment},${liste(niveauxIFC)})`);

  // Matériaux
  for (const [nom, elements] of materiaux) {
    const mat = ajouter(`IFCMATERIAL(${texte(nom)},$,$)`);
    ajouter(`IFCRELASSOCIATESMATERIAL(${guid()},$,$,$,${liste(elements)},${mat})`);
  }

  const date = new Date().toISOString().slice(0, 19);
  return [
    "ISO-10303-21;",
    "HEADER;",
    "FILE_DESCRIPTION(('ViewDefinition [DesignTransferView]'),'2;1');",
    `FILE_NAME(${texte(`${projet.nom}.ifc`)},'${date}',(''),(''),'Ossature','Ossature V1','');`,
    "FILE_SCHEMA(('IFC4'));",
    "ENDSEC;",
    "DATA;",
    ...lignes,
    "ENDSEC;",
    "END-ISO-10303-21;",
    "",
  ].join("\n");
}
