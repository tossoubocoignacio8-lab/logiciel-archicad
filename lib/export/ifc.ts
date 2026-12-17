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
 * ouvertures), portes, fenêtres, dalles, pièces (IfcSpace), revêtements de sol
 * et muraux (IfcCovering), mobilier (IfcFurniture, IfcSanitaryTerminal...).
 * Depuis la V1.2 : les TYPES du catalogue (IfcWallType, IfcDoorType, IfcWindowType,
 * IfcFurnitureType...), la composition des murs en COUCHES (IfcMaterialLayerSet),
 * les matériaux avec leurs propriétés physiques et les couleurs.
 */

import type { Mur, Projet } from "../modele/schema";
import { coteExterieur, directionMur, longueurMur, pieceDuCote, surfacePolygone } from "../modele/geometrie";
import {
  couchesDuMur,
  couleurFace,
  couleurMateriau,
  dimensionsMobilier,
  formeMobilier,
  objetCatalogue,
  revetementMural,
  trouverMateriau,
  trouverSol,
  typeFenetre,
  typeMur,
  typePorte,
  type Solide,
} from "../catalogue";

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
  const enumeration = (v: string) => `.${v}.`;

  // Points, directions et repères (réutilisables)
  const point3 = (x: number, y: number, z: number) => ajouter(`IFCCARTESIANPOINT((${reel(x)},${reel(y)},${reel(z)}))`);
  const point2 = (x: number, y: number) => ajouter(`IFCCARTESIANPOINT((${reel(x)},${reel(y)}))`);
  const dirZ = ajouter("IFCDIRECTION((0.,0.,1.))");
  const dirX = ajouter("IFCDIRECTION((1.,0.,0.))");
  const origine = point3(0, 0, 0);
  const repereOrigine = ajouter(`IFCAXIS2PLACEMENT3D(${origine},${dirZ},${dirX})`);

  /** Repère local : origine (x,y,z) et axe X orienté selon (dx,dy) */
  const repere = (x: number, y: number, z: number, dx = 1, dy = 0) => {
    const dir = Math.abs(dx - 1) < 1e-9 && Math.abs(dy) < 1e-9 ? dirX : ajouter(`IFCDIRECTION((${reel(dx)},${reel(dy)},0.))`);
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

  // --- Couleurs : un style de surface par couleur
  const styles = new Map<string, string>();
  const style = (couleur: string, transparence = 0) => {
    const cle = `${couleur}/${transparence}`;
    if (!styles.has(cle)) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(couleur.slice(i, i + 2), 16) / 255);
      const rgb = ajouter(`IFCCOLOURRGB($,${reel(r)},${reel(g)},${reel(b)})`);
      const ombrage = ajouter(`IFCSURFACESTYLESHADING(${rgb},${reel(transparence)})`);
      styles.set(cle, ajouter(`IFCSURFACESTYLE($,.BOTH.,(${ombrage}))`));
    }
    return styles.get(cle)!;
  };

  /** Solides extrudés → représentation « Body » (chaque solide avec sa couleur) */
  type Volume = { profil: string; hauteur: number; z: number; couleur?: string; transparence?: number };
  const representation = (volumes: Volume[]) => {
    const solides = volumes.map((v) => {
      const pos = v.z ? repere(0, 0, v.z) : repereOrigine;
      const solide = ajouter(`IFCEXTRUDEDAREASOLID(${v.profil},${pos},${dirZ},${reel(Math.max(v.hauteur, 0.001))})`);
      if (v.couleur?.startsWith("#")) ajouter(`IFCSTYLEDITEM(${solide},(${style(v.couleur, v.transparence)}),$)`);
      return solide;
    });
    const rep = ajouter(`IFCSHAPEREPRESENTATION(${corps},'Body','SweptSolid',${liste(solides)})`);
    return ajouter(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep}))`);
  };
  const extrusion = (profil: string, hauteur: number, decalageZ = 0, couleur?: string) =>
    representation([{ profil, hauteur, z: decalageZ, couleur }]);
  /** Profil rectangulaire centré en (cx, cy) */
  const rectangle = (cx: number, cy: number, lx: number, ly: number) => {
    const pos = ajouter(`IFCAXIS2PLACEMENT2D(${point2(cx, cy)},$)`);
    return ajouter(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${pos},${reel(Math.max(lx, 0.001))},${reel(Math.max(ly, 0.001))})`);
  };
  const cercle = (cx: number, cy: number, r: number) => {
    const pos = ajouter(`IFCAXIS2PLACEMENT2D(${point2(cx, cy)},$)`);
    return ajouter(`IFCCIRCLEPROFILEDEF(.AREA.,$,${pos},${reel(Math.max(r, 0.001))})`);
  };
  /** Profil polygonal quelconque */
  const polygone = (pts: { x: number; y: number }[]) => {
    const refs = pts.map((p) => point2(p.x, p.y));
    const poly = ajouter(`IFCPOLYLINE(${liste([...refs, refs[0]])})`);
    return ajouter(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${poly})`);
  };

  // --- Propriétés
  const valeurs = (vals: [string, string][]) => vals.map(([nom, valeur]) => ajouter(`IFCPROPERTYSINGLEVALUE(${texte(nom)},$,${valeur},$)`));
  const pset = (nomPset: string, vals: [string, string][]) => ajouter(`IFCPROPERTYSET(${guid()},$,${texte(nomPset)},$,${liste(valeurs(vals))})`);
  const proprietes = (el: string, nomPset: string, vals: [string, string][]) => {
    ajouter(`IFCRELDEFINESBYPROPERTIES(${guid()},$,$,$,(${el}),${pset(nomPset, vals)})`);
  };
  const longueurIFC = (v: number) => `IFCLENGTHMEASURE(${reel(v)})`;
  const surfaceIFC = (v: number) => `IFCAREAMEASURE(${reel(v)})`;
  const libelle = (v: string) => `IFCLABEL(${texte(v)})`;
  const booleen = (v: boolean) => `IFCBOOLEAN(${v ? ".T." : ".F."})`;
  const angleIFC = (deg: number) => `IFCPLANEANGLEMEASURE(${reel((deg * Math.PI) / 180)})`;

  // --- Matériaux : un IfcMaterial par identifiant (avec ses propriétés physiques)
  const materiauxIFC = new Map<string, string>();
  const materiau = (id: string, nomLibre?: string, categorie?: string) => {
    const cle = nomLibre ?? id;
    if (materiauxIFC.has(cle)) return materiauxIFC.get(cle)!;
    const cat = trouverMateriau(id);
    const nom = nomLibre ?? cat?.nom ?? id;
    const mat = ajouter(`IFCMATERIAL(${texte(nom)},$,${texte(categorie ?? cat?.ifc.categorie ?? "")})`);
    if (cat) {
      ajouter(`IFCMATERIALPROPERTIES('Pset_MaterialCommon',$,${liste(valeurs([["MassDensity", `IFCMASSDENSITYMEASURE(${reel(cat.ifc.masseVolumique)})`]]))},${mat})`);
      ajouter(`IFCMATERIALPROPERTIES('Pset_MaterialThermal',$,${liste(valeurs([["ThermalConductivity", `IFCTHERMALCONDUCTIVITYMEASURE(${reel(cat.ifc.conductivite)})`]]))},${mat})`);
    }
    materiauxIFC.set(cle, mat);
    return mat;
  };
  const associations = new Map<string, string[]>(); // matériau (ou jeu de couches) → éléments
  const lierMateriau = (mat: string, el: string) => associations.set(mat, [...(associations.get(mat) ?? []), el]);

  // --- Types : un type IFC par élément du catalogue utilisé
  const types = new Map<string, { ref: string; occurrences: string[] }>();
  const typeIFC = (cle: string, creer: () => string, occurrence: string) => {
    if (!types.has(cle)) types.set(cle, { ref: creer(), occurrences: [] });
    types.get(cle)!.occurrences.push(occurrence);
  };

  // Jeux de couches (un par composition réelle)
  const jeuxCouches = new Map<string, string>();
  const jeuDeCouches = (mur: Mur) => {
    const couches = couchesDuMur(mur);
    const cle = JSON.stringify(couches.map((c) => [c.materiau, Number(c.epaisseur.toFixed(4))]));
    if (!jeuxCouches.has(cle)) {
      const refs = couches.map((c) =>
        ajouter(
          `IFCMATERIALLAYER(${materiau(c.materiau)},${reel(c.epaisseur)},${c.fonction === "air" ? ".T." : ".F."},${texte(c.nom)},$,${texte(c.fonction)},$)`,
        ),
      );
      const t = typeMur(mur.typeId);
      jeuxCouches.set(cle, ajouter(`IFCMATERIALLAYERSET(${liste(refs)},${texte(t?.nom ?? `Mur ${couches[0].nom}`)},$)`));
    }
    return jeuxCouches.get(cle)!;
  };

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
    const espaceDePiece = new Map<string, string>();

    // --- Pièces (IfcSpace : volume de la pièce, du sol au plafond) + revêtement de sol
    for (const p of projet.pieces.filter((x) => x.niveauId === niveau.id)) {
      const plPiece = placement(plNiveau, repereOrigine);
      const forme = extrusion(polygone(p.contour), niveau.hauteur);
      const espace = ajouter(
        `IFCSPACE(${guid()},$,${texte(p.nom)},$,$,${plPiece},${forme},${texte(p.nom)},.ELEMENT.,.INTERNAL.,$)`,
      );
      espaces.push(espace);
      espaceDePiece.set(p.id, espace);
      const sol = trouverSol(p.materiauSol);
      proprietes(espace, "Pset_SpaceCommon", [
        ["Reference", `IFCIDENTIFIER(${texte(p.id)})`],
        ["NetPlannedArea", surfaceIFC(surfacePolygone(p.contour))],
      ]);
      proprietes(espace, "Revetements", [["Sol", libelle(sol?.nom ?? p.materiauSol)]]);
      if (sol) {
        const plSol = placement(plNiveau, repereOrigine);
        const formeSol = extrusion(polygone(p.contour), sol.epaisseur, 0, sol.couleur);
        const revSol = ajouter(`IFCCOVERING(${guid()},$,${texte(`Sol ${p.nom}`)},$,${texte(sol.nom)},${plSol},${formeSol},${texte(sol.id)},.FLOORING.)`);
        contenus.push(revSol);
        ajouter(`IFCRELCOVERSSPACES(${guid()},$,$,$,${espace},(${revSol}))`);
        lierMateriau(materiau(sol.id, sol.ifc.materiau, "finish"), revSol);
        typeIFC(`sol:${sol.id}`, () => ajouter(`IFCCOVERINGTYPE(${guid()},$,${texte(sol.nom)},$,$,$,$,${texte(sol.id)},${texte(sol.categorie)},.FLOORING.)`), revSol);
        proprietes(revSol, "Ossature", [["CatalogueId", libelle(sol.id)], ["Epaisseur", longueurIFC(sol.epaisseur)]]);
      }
    }

    // --- Murs, ouvertures, portes, fenêtres
    for (const mur of projet.murs.filter((m) => m.niveauId === niveau.id)) {
      const L = longueurMur(mur);
      const u = directionMur(mur);
      const plMur = placement(plNiveau, repere(mur.debut.x, mur.debut.y, 0, u.x, u.y));
      const type = typeMur(mur.typeId);
      const exterieur = type ? type.ifc.exterieur : pieceDuCote(projet, mur, "gauche") === null || pieceDuCote(projet, mur, "droite") === null;
      // Le mur est prolongé d'une demi-épaisseur à chaque bout (angles fermés)
      const forme = extrusion(rectangle(L / 2, 0, L + mur.epaisseur, mur.epaisseur), mur.hauteur, 0, couleurFace(mur, coteExterieur(projet, mur)));
      const ifcMur = ajouter(`IFCWALL(${guid()},$,${texte(type ? `${type.nom}` : `Mur ${mur.id}`)},$,$,${plMur},${forme},${texte(mur.id)},${enumeration(type?.ifc.typePredefini ?? "STANDARD")})`);
      contenus.push(ifcMur);
      // Couches : le jeu de couches va sur le type, son « usage » (position) sur le mur
      const jeu = jeuDeCouches(mur);
      const usage = ajouter(`IFCMATERIALLAYERSETUSAGE(${jeu},.AXIS2.,.POSITIVE.,${reel(-mur.epaisseur / 2)},$)`);
      lierMateriau(usage, ifcMur);
      if (type) {
        typeIFC(
          `mur:${type.id}`,
          () => {
            const commun = pset("Pset_WallCommon", [["IsExternal", booleen(type.ifc.exterieur)], ["LoadBearing", booleen(type.ifc.porteur)], ["Reference", `IFCIDENTIFIER(${texte(type.id)})`]]);
            const t = ajouter(`IFCWALLTYPE(${guid()},$,${texte(type.nom)},$,$,(${commun}),$,${texte(type.id)},${texte(type.categorie)},${enumeration(type.ifc.typePredefini)})`);
            lierMateriau(jeuDeCouches({ ...mur, epaisseur: type.couches.reduce((s, c) => s + c.epaisseur, 0) }), t);
            return t;
          },
          ifcMur,
        );
      }
      proprietes(ifcMur, "Pset_WallCommon", [["IsExternal", booleen(exterieur)], ["LoadBearing", booleen(type?.ifc.porteur ?? true)]]);
      proprietes(ifcMur, "Dimensions", [
        ["Longueur", longueurIFC(L)],
        ["Epaisseur", longueurIFC(mur.epaisseur)],
        ["Hauteur", longueurIFC(mur.hauteur)],
      ]);

      // Revêtements muraux (IfcCovering de type habillage, rattachés au mur)
      const revetements: string[] = [];
      for (const [face, rev] of [["gauche", mur.revetementGauche], ["droite", mur.revetementDroite]] as const) {
        if (!rev) continue;
        const cat = revetementMural(rev.id);
        const piece = pieceDuCote(projet, mur, face);
        const nom = `${cat?.nom ?? rev.id} – face ${face}${piece ? ` (${piece.nom})` : " (extérieur)"}`;
        const c = ajouter(`IFCCOVERING(${guid()},$,${texte(nom)},$,${texte(cat?.nom ?? rev.id)},$,$,${texte(rev.id)},.CLADDING.)`);
        revetements.push(c);
        contenus.push(c);
        lierMateriau(materiau(rev.id, cat?.ifc.materiau ?? rev.id, "finish"), c);
        proprietes(c, "Ossature", [
          ["CatalogueId", libelle(rev.id)],
          ["Face", libelle(face)],
          ["Couleur", libelle(rev.couleur ?? cat?.couleur ?? "")],
          ["Epaisseur", longueurIFC(cat?.epaisseur ?? 0.01)],
        ]);
        if (cat) typeIFC(`rev:${cat.id}`, () => ajouter(`IFCCOVERINGTYPE(${guid()},$,${texte(cat.nom)},$,$,$,$,${texte(cat.id)},${texte(cat.categorie)},.CLADDING.)`), c);
      }
      if (revetements.length) ajouter(`IFCRELCOVERSBLDGELEMENTS(${guid()},$,$,$,${ifcMur},${liste(revetements)})`);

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

        // La menuiserie (porte ou fenêtre) : un panneau dans le trou, avec la vitre
        const plMenuiserie = placement(plTrou, repereOrigine);
        const tp = o.porte ? typePorte(o.typeId) : undefined;
        const tf = o.porte ? undefined : typeFenetre(o.typeId);
        const couleur = tp?.couleur ?? tf?.couleur ?? couleurMateriau(o.materiau);
        const formeMenuiserie = o.porte
          ? representation([{ profil: rectangle(0, 0, o.largeur, 0.05), hauteur: o.hauteur, z: 0, couleur }])
          : representation([
              { profil: rectangle(0, 0, o.largeur, 0.08), hauteur: 0.07, z: 0, couleur },
              { profil: rectangle(0, 0, o.largeur, 0.08), hauteur: 0.07, z: o.hauteur - 0.07, couleur },
              { profil: rectangle(-o.largeur / 2 + 0.035, 0, 0.07, 0.08), hauteur: o.hauteur - 0.14, z: 0.07, couleur },
              { profil: rectangle(o.largeur / 2 - 0.035, 0, 0.07, 0.08), hauteur: o.hauteur - 0.14, z: 0.07, couleur },
              { profil: rectangle(0, 0, Math.max(o.largeur - 0.14, 0.01), 0.02), hauteur: o.hauteur - 0.14, z: 0.07, couleur: "#8FC3EA", transparence: 0.6 },
            ]);
        const nomType = tp?.nom ?? tf?.nom;
        const nom = texte(nomType ?? `${o.porte ? "Porte" : "Fenêtre"} ${o.id}`);
        let menuiserie: string;
        if (o.porte) {
          const op = tp?.ifc.operation ?? "SINGLE_SWING_LEFT";
          const opLibre = tp?.ifc.operationLibre ? texte(tp.ifc.operationLibre) : "$";
          menuiserie = ajouter(
            `IFCDOOR(${guid()},$,${nom},$,$,${plMenuiserie},${formeMenuiserie},${texte(o.id)},${reel(o.hauteur)},${reel(o.largeur)},${enumeration(tp?.ifc.typePredefini ?? "DOOR")},${enumeration(op)},${opLibre})`,
          );
          if (tp) {
            typeIFC(
              `porte:${tp.id}`,
              () => {
                const commun = pset("Pset_DoorCommon", [["IsExternal", booleen(tp.ifc.exterieur)], ["Reference", `IFCIDENTIFIER(${texte(tp.id)})`]]);
                const t = ajouter(
                  `IFCDOORTYPE(${guid()},$,${texte(tp.nom)},$,$,(${commun}),$,${texte(tp.id)},${texte(tp.categorie)},${enumeration(tp.ifc.typePredefini)},${enumeration(op)},.F.,${opLibre})`,
                );
                lierMateriau(materiau(tp.materiau), t);
                return t;
              },
              menuiserie,
            );
          }
        } else {
          const part = tf?.ifc.partitionnement ?? "SINGLE_PANEL";
          menuiserie = ajouter(
            `IFCWINDOW(${guid()},$,${nom},$,$,${plMenuiserie},${formeMenuiserie},${texte(o.id)},${reel(o.hauteur)},${reel(o.largeur)},${enumeration(tf?.ifc.typePredefini ?? "WINDOW")},${enumeration(part)},$)`,
          );
          if (tf) {
            typeIFC(
              `fenetre:${tf.id}`,
              () => {
                const commun = pset("Pset_WindowCommon", [["IsExternal", booleen(true)], ["Reference", `IFCIDENTIFIER(${texte(tf.id)})`]]);
                const panneau = ajouter(`IFCWINDOWPANELPROPERTIES(${guid()},$,'Ouvrant',$,${enumeration(tf.ifc.operation)},.MIDDLE.,$,$,$)`);
                const t = ajouter(
                  `IFCWINDOWTYPE(${guid()},$,${texte(tf.nom)},$,$,(${commun},${panneau}),$,${texte(tf.id)},${texte(tf.categorie)},${enumeration(tf.ifc.typePredefini)},${enumeration(part)},.F.,$)`,
                );
                lierMateriau(materiau(tf.materiau), t);
                return t;
              },
              menuiserie,
            );
          }
          proprietes(menuiserie, "Ossature_Fenetre", [
            ["Fonctionnement", libelle(tf?.fonctionnement ?? "battant")],
            ["Protection", libelle(o.protection ?? tf?.protection ?? "aucune")],
          ]);
        }
        ajouter(`IFCRELFILLSELEMENT(${guid()},$,$,$,${trou},${menuiserie})`);
        contenus.push(menuiserie);
        lierMateriau(materiau(trouverMateriau(o.materiau)?.id ?? o.materiau), menuiserie);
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
      const forme = extrusion(polygone(d.contour), d.epaisseur, 0, couleurMateriau(d.materiau));
      const dalle = ajouter(`IFCSLAB(${guid()},$,${texte(`Dalle ${d.id}`)},$,$,${plDalle},${forme},${texte(d.id)},.FLOOR.)`);
      contenus.push(dalle);
      lierMateriau(materiau(trouverMateriau(d.materiau)?.id ?? d.materiau), dalle);
      proprietes(dalle, "Dimensions", [
        ["Epaisseur", longueurIFC(d.epaisseur)],
        ["Surface", surfaceIFC(surfacePolygone(d.contour))],
      ]);
    }

    // --- Mobilier et décoration (formes simples du catalogue)
    for (const m of projet.mobilier.filter((x) => x.niveauId === niveau.id)) {
      const cat = objetCatalogue(m.catalogueId);
      const dim = dimensionsMobilier(m);
      const a = (m.rotation * Math.PI) / 180;
      const plMeuble = placement(plNiveau, repere(m.x, m.y, dim.altitude, Math.cos(a), Math.sin(a)));
      const { solides } = formeMobilier(m);
      const forme = representation(
        solides.map((s: Solide) =>
          s.t === "b"
            ? { profil: rectangle(s.cx, s.cy, s.dx, s.dy), hauteur: s.dz, z: s.z, couleur: s.couleur, transparence: 1 - s.opacite }
            : { profil: cercle(s.cx, s.cy, s.r), hauteur: s.h, z: s.z, couleur: s.couleur, transparence: 1 - s.opacite },
        ),
      );
      const classe = (cat?.ifc.classe ?? "IfcFurniture").toUpperCase();
      const predefini = cat?.ifc.typePredefini ?? "USERDEFINED";
      const nomMeuble = cat?.nom ?? m.catalogueId;
      const meuble = ajouter(`${classe}(${guid()},$,${texte(nomMeuble)},$,${texte(nomMeuble)},${plMeuble},${forme},${texte(m.id)},${enumeration(predefini)})`);
      contenus.push(meuble);
      if (cat) {
        typeIFC(
          `meuble:${cat.id}`,
          () =>
            classe === "IFCFURNITURE"
              ? ajouter(`IFCFURNITURETYPE(${guid()},$,${texte(cat.nom)},$,$,$,$,${texte(cat.id)},${texte(cat.categorie)},.NOTDEFINED.,${enumeration(predefini)})`)
              : ajouter(`${classe}TYPE(${guid()},$,${texte(cat.nom)},$,$,$,$,${texte(cat.id)},${texte(cat.categorie)},${enumeration(predefini)})`),
          meuble,
        );
      }
      proprietes(meuble, "Ossature_Mobilier", [
        ["CatalogueId", libelle(m.catalogueId)],
        ["Categorie", libelle(cat?.categorie ?? "")],
        ["Largeur", longueurIFC(dim.largeur)],
        ["Profondeur", longueurIFC(dim.profondeur)],
        ["Hauteur", longueurIFC(dim.hauteur)],
        ["Rotation", angleIFC(m.rotation)],
      ]);
    }

    if (contenus.length) {
      ajouter(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${guid()},$,$,$,${liste(contenus)},${ifcNiveau})`);
    }
    if (espaces.length) ajouter(`IFCRELAGGREGATES(${guid()},$,$,$,${ifcNiveau},${liste(espaces)})`);
  }
  ajouter(`IFCRELAGGREGATES(${guid()},$,$,$,${batiment},${liste(niveauxIFC)})`);

  // Types : chacun relié à ses occurrences, et déclaré dans le projet
  for (const { ref, occurrences } of types.values()) {
    ajouter(`IFCRELDEFINESBYTYPE(${guid()},$,$,$,${liste(occurrences)},${ref})`);
  }
  if (types.size) ajouter(`IFCRELDECLARES(${guid()},$,'Types du catalogue',$,${ifcProjet},${liste([...types.values()].map((t) => t.ref))})`);

  // Matériaux, jeux de couches et usages
  for (const [mat, elements] of associations) {
    ajouter(`IFCRELASSOCIATESMATERIAL(${guid()},$,$,$,${liste(elements)},${mat})`);
  }

  const date = new Date().toISOString().slice(0, 19);
  return [
    "ISO-10303-21;",
    "HEADER;",
    "FILE_DESCRIPTION(('ViewDefinition [DesignTransferView]'),'2;1');",
    `FILE_NAME(${texte(`${projet.nom}.ifc`)},'${date}',(''),(''),'Ossature','Ossature V1.2','');`,
    "FILE_SCHEMA(('IFC4'));",
    "ENDSEC;",
    "DATA;",
    ...lignes,
    "ENDSEC;",
    "END-ISO-10303-21;",
    "",
  ].join("\n");
}
