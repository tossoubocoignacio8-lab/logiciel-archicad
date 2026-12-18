# Ossature — atelier d'architecture piloté par l'IA (version 1.3)

**Ossature** est un logiciel d'architecture en ligne. On y conçoit un bâtiment
en 2D et en 3D, **à la main** ou **en le décrivant à l'IA**, qui est le moteur
de conception. Tout fonctionne dans le navigateur (Chrome), sans rien installer.

```
             ┌──────────────── le MODÈLE (JSON) : la seule source de vérité ────────────────┐
  vous  ──►  │ niveaux · murs · portes · fenêtres · dalles · pièces · mobilier (en mètres)   │
  l'IA  ──►  └───────────────────────┬───────────────────────────────────────────────────────┘
                                     │ « typeId », « catalogueId »… renvoient au
                                     ▼ CATALOGUE (dossier catalogue/, fichiers JSON)
                 types de murs · portes · fenêtres · matériaux · sols · revêtements · meubles
                 │            │             │              │               │
              Plan 2D        3D         Façades          Coupe        Export IFC / PNG / SVG
```

Chaque vue est **calculée à partir du modèle** : modifier un mur dans le plan
met automatiquement à jour la 3D, les façades, la coupe et l'export IFC.

**Nouveau en version 1.2** : de vraies **bibliothèques d'éléments** (19 types de murs, 17 portes,
17 fenêtres, 20 matériaux, 21 sols, 14 revêtements muraux, 41 meubles, 19 objets de décoration)
qu'on glisse sur le plan, et un **espace de travail personnalisable** (5 thèmes, couleurs, disposition).

**Nouveau en version 1.3** :
- une **nouvelle barre d'outils** (colonne d'icônes, bulles avec raccourci, variantes par appui long ou clic droit),
  de nouveaux outils (**Cotation**, **Texte**, **Main**, **Zoom**, **Rasoir**, **Gomme**), copier/couper/coller
  et un panneau **Historique** (150 étapes nommées) ;
- une **IA minutieuse** : chaque plan est contrôlé par un **vérificateur géométrique** (chevauchements, fenêtres
  dans les murs extérieurs, dégagements, accès, surfaces…), corrigé automatiquement, puis renvoyé à l'IA
  si des erreurs restent ; un **rapport de vérification** s'affiche, et les erreurs sont entourées en rouge
  pendant que vous dessinez ;
- une **discussion génie civil** (fondations, béton armé, assainissement, métrés…) avec formulaire d'étude de sol ;
- du **mobilier du monde entier** (10 styles, 8 nouvelles catégories, 123 meubles au total), des filtres,
  un générateur de **meuble sur mesure** et l'**import de modèles 3D** (GLB / OBJ).

---

## 1. Utiliser Ossature

En haut de l'écran, deux **modes de travail** :

### Mode « Je dessine »

À gauche (ou en haut, selon vos réglages), la **barre d'outils** : une colonne d'icônes. Survolez une icône
pour voir son nom et son raccourci. Un **petit triangle** dans le coin signale un groupe : **appui long** ou
**clic droit** ouvre ses variantes (types de murs, de portes, de fenêtres, de meubles ; Sélection ↔ Déplacer ;
Main ↔ Zoom). L'outil actif est surligné de la couleur d'accent du thème.

| Outil | Touche | Ce qu'il fait |
|---|---|---|
| **Sélection** | V | Cliquez sur un élément pour voir et modifier ses propriétés. Glissez-le pour le déplacer, tirez ses poignées. Glisser dans le vide déplace la vue. |
| **Déplacer** | M | Glissez directement un mur, une pièce, une porte, une fenêtre, une cote ou un texte. Quand un mur bouge, les murs et les pièces qui le touchent suivent. |
| **Mur** | W | Cliquez le début puis la fin : les murs s'enchaînent. Double-clic, clic droit ou Échap pour arrêter. |
| **Porte** / **Fenêtre** | D / F | Cliquez sur un mur pour y poser une porte ou une fenêtre (du type choisi). |
| **Pièce** | R | Cliquez les coins, puis le premier point (ou double-clic / Entrée) pour la fermer. |
| **Mobilier** | B | Chaque clic pose le meuble choisi dans les variantes (lit, canapé, table…). |
| **Cotation** | Q | Deux clics : une ligne de cote avec sa longueur. |
| **Texte** | T | Un clic, puis tapez le texte (annotation sur le plan). |
| **Main** | H (ou Espace maintenu) | Déplace la vue. |
| **Zoom** | Z | Clic = zoom avant, Alt+clic = zoom arrière. |
| **Coupe** | S | Deux points : la ligne de coupe A–A' apparaît et l'onglet « Coupe » s'ouvre. |
| **Rasoir** | C | Cliquez sur un mur (ou une cote) : il est coupé en deux à cet endroit. Les ouvertures suivent leur morceau. |
| **Gomme** | E | Cliquez sur un élément pour l'effacer, ou glissez pour effacer tout ce que vous touchez (une seule étape d'historique). |

**Autres raccourcis** :

| Raccourci | Action |
|---|---|
| Ctrl+Z | Annuler |
| Ctrl+Y ou Ctrl+Maj+Z | Rétablir |
| Ctrl+C / Ctrl+X / Ctrl+V | Copier / couper / coller l'élément sélectionné (un mur est copié avec ses portes et fenêtres) |
| Ctrl+D | Dupliquer |
| Suppr | Effacer l'élément sélectionné |
| O / Maj+O | Tourner le meuble sélectionné de +15° / −15° |
| Échap | Arrêter le dessin en cours, désélectionner |

- **Annuler / rétablir** : aussi avec les flèches en haut de l'écran.
- **Historique** (3e onglet du panneau de droite) : la liste des étapes nommées (« Mur ajouté », « Porte déplacée »,
  « Mur coupé en deux », « Plan généré par l'IA »…). Cliquez sur une étape pour revenir à ce moment ; une nouvelle
  modification efface alors les étapes suivantes. Les 150 dernières étapes sont gardées (pendant la session).
- **Aimantation** (en bas) : les points s'accrochent à la trame (10 cm par défaut, réglable), aux bouts des murs, et les murs à l'horizontale/verticale.
- **Molette** : zoom. Boutons **+ / − / ⤢** en haut à droite du plan.
- **Panneau des propriétés** : propriétés de l'élément choisi. Sans sélection : informations du projet et bouton « Créer la dalle de sol sous les murs ».
  - **Mur** : *type de mur* (parpaing, BTC, brique, béton banché, cloison…), sa composition couche par couche,
    et le **revêtement de chaque face** (peinture avec choix de la couleur, enduit, faïence, pierre, bois, papier peint).
    « Inverser les faces du mur » échange l'intérieur et l'extérieur.
  - **Porte / fenêtre** : *type* (battante, coulissante, galandage, garage, oscillo-battante, persiennes…) et,
    pour une fenêtre, sa *protection* (volets battants, volet roulant, grille), toujours côté extérieur.
  - **Pièce** : *revêtement de sol* (carrelage de plusieurs formats, grès cérame, parquet, béton ciré, terrazzo…).
  - **Meuble** : dimensions, hauteur de pose, rotation (boutons ±15° et 90°, ou valeur libre), couleur, **Dupliquer**.
- **Demander à l'IA** (en bas à droite) : tapez une demande sur le plan en cours, par exemple
  « ajoute une fenêtre dans la chambre » ou « agrandis le salon de 2 m ». Si un élément est
  sélectionné, l'IA sait que « ce mur » ou « cette pièce » le désigne.

### La Bibliothèque (à côté des outils)

- **Onglets** : Mobilier, Décoration, Murs, Portes, Fenêtres, Sols, Revêtements muraux, Matériaux ;
  puis des **catégories** (Salon, Cuisine, Chambre, Salle d'eau, Extérieur…).
- **Recherche** dans tout le catalogue, sans se soucier des accents : « lit 160 », « gres cerame », « persiennes ».
- **Glissez une vignette sur le plan** pour la poser :
  - un **meuble** ou un objet de décoration se pose où on le lâche ;
  - une **porte** ou une **fenêtre** se pose dans le mur le plus proche ;
  - un **type de mur** remplace le type du mur visé ;
  - un **sol** s'applique à la pièce visée ; un **revêtement mural** à la face du mur visée (côté de la souris) ;
  - un **matériau** s'applique au mur, à la porte, à la fenêtre ou à la dalle visé.
- Sans glisser (écran tactile) : **cliquez la vignette, puis le plan** (Maj+clic pour en poser plusieurs, Échap pour arrêter).
  Cliquer un type de mur, de porte ou de fenêtre le choisit pour l'outil correspondant.
- **Meubles** : glissez-les pour les déplacer ; tirez la **poignée ronde** pour les tourner (par pas de 15°,
  rotation libre avec **Maj**) ; touche **O** = +15°, **Maj+O** = −15°, **Ctrl+D** = dupliquer.
- Le bouton **‹** replie la Bibliothèque ou les Propriétés pour agrandir le plan.
- **Filtres** (mobilier et décoration) : par **pièce** (chambre, salon, bureau, buanderie, commerce, espace de prière…),
  par **style** (scandinave, japonais, industriel, marocain, africain contemporain, classique français, américain,
  méditerranéen, tropical, minimaliste) et par **largeur**. Ils se combinent avec la recherche.
- **Mes meubles** (dernier onglet) :
  - **Meuble sur mesure** : décrivez un meuble en français (« banc en bois de 1,80 m avec dossier »), donnez si
    vous voulez ses dimensions en cm, puis « Créer le meuble ». L'IA le dessine en volumes simples ; il est vérifié
    puis rangé dans « Mes meubles ».
  - **Importer un modèle 3D** (.glb, .gltf en un seul fichier, ou .obj ; **5 Mo au maximum**). Cochez la case
    sur les droits d'utilisation : n'importez que vos créations ou des modèles dont la licence le permet (CC0,
    CC-BY en citant l'auteur…). Le fichier reste **dans ce navigateur** : le modèle s'affiche en 3D, mais le plan,
    les façades et l'IFC utilisent sa boîte englobante. Les unités sont devinées (un modèle de plus de 10 m est
    considéré en centimètres) : ajustez les dimensions après l'avoir posé.
  - Ces meubles sont gardés dans le navigateur et **recopiés dans le projet** dès qu'on les pose (un projet
    exporté en .json les contient ; seul le fichier 3D importé ne voyage pas).

Tout ce qui est posé apparaît dans le **plan 2D** (symboles d'architecte : sens d'ouverture des portes,
vantaux des fenêtres, volets, hachures d'isolant), en **3D**, sur les **façades** et dans l'**export IFC**.

### Mode « L'IA conçoit »

1. Cliquez sur **L'IA conçoit**.
2. Décrivez le projet en français, par exemple :
   *« maison de plain-pied de 120 m², 3 chambres, salon ouvert sur la cuisine, 2 salles d'eau »*.
3. Cliquez sur **Concevoir le plan** (10 secondes à 3 minutes, vérification comprise).
4. L'IA dessine le plan complet puis vous rend la main en **mode vérification** (bandeau orange) :
   modifiez à la main avec les outils, ou redemandez à l'IA. « Refuser la proposition » revient au plan précédent.
   L'onglet **Vérification** montre le rapport du vérificateur (voir plus bas).

L'IA connaît le catalogue : elle choisit les types de murs, portes, fenêtres et sols, et **meuble les pièces
si vous le demandez** (« maison meublée… »). En mode « Je dessine », la zone **Demander à l'IA** comprend
aussi « mets du carrelage 60×60 dans le salon » ou « meuble la chambre 1 ».

### Le rapport de vérification (IA minutieuse)

Chaque plan est contrôlé par un **vérificateur écrit en code** (pas par l'IA), qui teste :

- murs sans doublon ni croisement ; portes et fenêtres entièrement dans leur mur, à 10 cm au moins des angles,
  sans se chevaucher ; **fenêtres seulement dans les murs extérieurs** ;
- meubles entièrement dans leur pièce, hors des murs, sans chevauchement, ne bloquant ni le débattement d'une
  porte ni une fenêtre ; **dégagements** : 70 cm de chaque côté d'un lit, 1 m devant la cuisine, 60 cm devant
  WC, douche et baignoire, 70 cm devant lavabo, armoire et bureau ; **passages de 90 cm** entre les portes ;
- chaque pièce a une porte, chambres et séjour une fenêtre ; chambre ≥ 9 m², séjour ≥ 18 m² ;
  toutes les pièces accessibles depuis l'entrée ; salle d'eau proche des chambres.

Quand **l'IA** propose un plan : vérification → **corrections automatiques par le code** (recalage d'une
ouverture, fenêtre déplacée vers un mur extérieur, porte ou fenêtre ajoutée, meuble replacé contre un mur…)
→ s'il reste des erreurs, elles sont **renvoyées à l'IA** avec leur liste précise (jusqu'à 3 tours, avec le
modèle rapide). L'onglet **Vérification** (2e onglet à droite) montre alors : ✓ les contrôles réussis,
⚠ les problèmes restants (cliquez dessus : le plan zoome sur l'endroit), et la liste des corrections faites
avec leur motif. Le bouton **Corriger automatiquement** relance les corrections du code.

En mode **Je dessine**, la vérification tourne en continu : les éléments en erreur sont **entourés en rouge**
sur le plan (survolez-les pour lire l'explication) et une pastille sur l'onglet Vérification en donne le nombre.
Les surfaces minimales n'y sont qu'un avertissement (un studio peut avoir moins de 18 m²).

### La discussion génie civil

4e onglet du panneau de droite. Un assistant expert (même IA que pour les plans), qui **connaît votre projet**
(murs, pièces, surfaces, étude de sol) et répond en français sur : étude de sol, fondations, structure, béton
armé, maçonnerie, toiture, assainissement, voirie, métrés et devis, planning, pathologies, en s'appuyant sur les
Eurocodes, les DTU et la pratique courante au Bénin et en Afrique de l'Ouest.

- **Étude de sol** : dépliez le formulaire et notez les résultats de votre rapport (type de sol, contrainte
  admissible, nappe, essais SPT, pénétromètre, pressiomètre, granulométrie, limites d'Atterberg). L'assistant
  s'en sert pour ses réponses.
- **Propositions** : l'assistant peut proposer une modification (fondation, chaînages, type des murs extérieurs
  ou des cloisons, épaisseur de dalle, hauteur des murs). **Rien n'est appliqué sans votre confirmation** ;
  une proposition appliquée est une étape d'historique (donc annulable).
- La discussion est **enregistrée avec le projet** (et dans l'export .json). Chaque réponse s'exporte en
  **texte (.txt)** ou en **PDF simple**.
- **Limites** : ce sont des **estimations indicatives**. Elles ne remplacent ni une étude géotechnique réalisée
  par un laboratoire agréé, ni la vérification des calculs par un ingénieur structure qualifié (rappel affiché
  en permanence). L'IA peut se tromper : vérifiez les chiffres. Les réponses prennent 5 à 60 secondes et
  consomment le même quota gratuit que la conception de plans.

### Personnaliser mon espace

Le bouton **roue dentée** (en haut à droite) ouvre la page **Personnaliser mon espace** (adresse `/personnaliser`) :

- **5 thèmes** : *Calque* (clair, sobre), *Atelier de nuit* (sombre), *Bleu de plan* (traits blancs sur bleu,
  cotes en chasse fixe), *Terre cuite* (chaleureux), *Contraste élevé* (noir, blanc, jaune, bordures épaisses) ;
- **chaque couleur** modifiable : fond, panneaux, accent, second accent, traits du plan, grille ;
- **formes** : Droit (0 px), Standard (8 px), Arrondi doux (14 px), Pilule ; bordures fines ou épaisses ;
- **disposition** : outils à gauche ou en haut, propriétés à droite ou à gauche, panneaux repliés,
  densité compacte / normale / aérée ;
- **taille du texte**, **épaisseur des traits** du plan, **pas de la grille** (5 cm à 1 m) ;
- **Lisibilité** : un tableau vérifie le contraste de chaque texte (règle WCAG) ; si une couleur rend un texte
  difficile à lire, le bouton « Corriger la lisibilité » ajuste les couleurs ;
- **Enregistrer comme « Mon thème »**, **Revenir au thème par défaut**, **Exporter / Importer** un thème (.json).

Tout change **immédiatement** (aperçu en direct) et reste enregistré dans ce navigateur.

### Les vues (onglets)

- **Plan 2D** : noms des pièces et surfaces en m².
- **3D** : clic gauche pour tourner, molette pour zoomer, clic droit pour déplacer. Cliquer un élément le sélectionne.
- **Façades** : nord, sud, est et ouest, générées depuis le modèle.
- **Coupe** : selon la ligne tracée avec l'outil Coupe.

### Valider le projet

Le bouton **Valider le projet** passe le projet en **lecture seule** et lance une animation de
caméra autour du bâtiment (base de la future visite 3D). « Reprendre la modification » le déverrouille.

### Exporter

Bouton **Exporter** :
- **Maquette IFC** (.ifc) : le format standard du BIM, lisible par les logiciels professionnels.
  Elle contient les **types** (IfcWallType, IfcDoorType, IfcWindowType, types de meubles), les **matériaux**
  (avec masse volumique et conductivité thermique), la **composition des murs en couches**
  (IfcMaterialLayerSet), les **revêtements** de sols et de murs (IfcCovering) et le **mobilier**
  (IfcFurniture, IfcSanitaryTerminal, IfcElectricAppliance, IfcLightFixture, IfcTank) ;
- **Plan 2D** en image **PNG** ou en **SVG** (vectoriel, avec titre, échelle et nord) ;
- **Sauvegarde du projet** (.json) et **Ouvrir une sauvegarde** : pour garder une copie ou changer d'ordinateur.

### Sauvegarde automatique

Le projet est enregistré **automatiquement dans votre navigateur** (en bas : « ✓ Enregistré »).
Il est retrouvé quand vous revenez sur le site, **sur le même ordinateur et le même navigateur**.
Pour plus de sécurité, exportez de temps en temps la sauvegarde .json.

---

## 2. Le moteur IA (Google Gemini, gratuit)

### Où se trouve la clé GEMINI_API_KEY ?

La clé n'est **jamais** écrite dans le code. Elle est rangée dans Vercel :

1. Allez sur <https://vercel.com> → votre projet **logiciel-archicad**.
2. Onglet **Settings** → **Environment Variables**.
3. Vous y voyez **GEMINI_API_KEY** (cochée pour *Production*, et si possible *Preview*).

Pour obtenir ou renouveler une clé gratuite : <https://aistudio.google.com> → **Get API key**.
Après avoir modifié la clé dans Vercel, il faut **redéployer** (onglet *Deployments* → ⋯ → *Redeploy*).

### Comment ça marche ?

- Le navigateur n'appelle **jamais** Gemini directement : il envoie la demande à la route
  serveur `/api/ia` (fichier `app/api/ia/route.ts`), qui seule connaît la clé.
- L'IA renvoie un modèle de bâtiment en JSON. Il est **toujours vérifié** (schéma Zod +
  cohérence : chaque porte dans un mur existant, qui tient dans le mur, etc.).
- S'il est invalide, on renvoie les erreurs à l'IA et on **réessaie une fois**. Sinon, un message clair s'affiche.
- **Limites de l'offre gratuite** : si vous faites trop de demandes en une minute, ou si le quota du
  jour est atteint, un message en français l'explique. Le mode « Je dessine » continue de fonctionner.

### Changer de modèle Gemini

Dans `lib/ia/fournisseur.ts`, la variable `MODELE_GEMINI` vaut `"gemini-flash-latest"`
(toujours le dernier modèle Flash). Vous pouvez écrire un nom précis (ex. `"gemini-2.5-flash"`),
ou, sans toucher au code, ajouter dans Vercel une variable **GEMINI_MODEL** avec le nom voulu.

### Passer plus tard à Claude (Anthropic)

Tout ce qui parle à l'IA est dans **un seul fichier** : `lib/ia/fournisseur.ts`.

1. Créez une clé sur <https://console.anthropic.com> (service payant).
2. Dans Vercel → Settings → Environment Variables, ajoutez **ANTHROPIC_API_KEY**.
3. Dans `lib/ia/fournisseur.ts`, remplacez `const FOURNISSEUR: "gemini" | "claude" = "gemini";`
   par `... = "claude";` (le modèle utilisé est dans `MODELE_CLAUDE`).
4. Faites `git add .`, `git commit -m "Passage à Claude"`, `git push` : Vercel redéploie.

---

## 3. À quoi sert chaque fichier

| Fichier / dossier | Rôle |
|---|---|
| `app/page.tsx`, `app/layout.tsx` | La page web (elle affiche l'éditeur ; le cadre applique le thème avant l'affichage). |
| `app/personnaliser/page.tsx` | La page « Personnaliser mon espace ». |
| `app/globals.css` | L'apparence : tout passe par des **variables CSS** (`--fond`, `--accent`, `--rayon`…). |
| `catalogue/*.json` | **Le catalogue** (données, sans code) : `murs.json`, `portes.json`, `fenetres.json`, `materiaux.json`, `sols.json`, `revetements-muraux.json`, `mobilier.json`, `decoration.json`, et `formes.json` (la forme 3D des meubles). `mobilier-monde.json` et `formes-monde.json` sont produits par `outils/generer_catalogue_monde.py`. |
| `lib/catalogue/index.ts` | Lit et vérifie le catalogue ; recherche, couleurs, couches des murs, formes des meubles. |
| `lib/espace/themes.ts` | Les 5 thèmes, le calcul des couleurs et des contrastes, l'import/export. |
| `lib/espace/useEspace.ts` | Les préférences d'affichage partagées par l'éditeur et la page Personnaliser. |
| `components/Bibliotheque.tsx` | Le panneau Bibliothèque (onglets, recherche, vignettes dessinées en SVG). |
| `components/Personnaliser.tsx` | Le contenu de la page Personnaliser (réglages + aperçu). |
| `app/api/ia/route.ts` | La route serveur du moteur IA (`/api/ia`). |
| `components/Editeur.tsx` | L'application : modes, onglets, annuler/rétablir, sauvegarde, exports. |
| `components/Plan2D.tsx` | L'éditeur de plan 2D : outils, aimantation, souris. |
| `components/Vue3D.tsx` | La vue 3D (three.js). |
| `components/VuesElevation.tsx` | Les façades et la coupe. |
| `components/PanneauProprietes.tsx` | Le panneau des propriétés (à droite). |
| `components/PanneauIA.tsx` | Les zones de saisie pour l'IA. |
| `components/Icones.tsx` | Les icônes et le logo. |
| `components/BarreOutils.tsx` | La barre d'outils (groupes, variantes, raccourcis). |
| `components/RapportVerification.tsx` | L'onglet « Vérification ». |
| `components/PanneauHistorique.tsx` | L'onglet « Historique ». |
| `components/PanneauGenieCivil.tsx` | L'onglet « Génie civil » (discussion, étude de sol, exports). |
| `lib/verification/` | **Le vérificateur de plans** (`verifier.ts`), les règles des meubles (`regles.ts`), les corrections automatiques (`corriger.ts`). |
| `lib/historique.ts` | Annuler / rétablir et les noms des étapes. |
| `lib/genie-civil/index.ts` | Résumé du projet pour l'assistant, application des propositions. |
| `lib/ia/genie-civil.ts`, `app/api/discussion/route.ts` | L'assistant génie civil (côté serveur). |
| `lib/ia/meuble.ts`, `app/api/meuble/route.ts` | Le générateur de meubles sur mesure (côté serveur). |
| `lib/catalogue/modeles3d.ts` | Les modèles 3D importés (gardés dans le navigateur). |
| `lib/export/pdf.ts` | Un petit générateur de PDF (texte simple). |
| `lib/modele/schema.ts` | **Le modèle de bâtiment** (format JSON + vérifications Zod). |
| `lib/modele/geometrie.ts` | Calculs : longueurs, surfaces, intersections… |
| `lib/modele/operations.ts` | Ajouter, modifier, déplacer, supprimer des éléments. |
| `lib/ia/fournisseur.ts` | **Le seul fichier qui parle au service d'IA** (Gemini ou Claude). |
| `lib/ia/moteur.ts` | Le moteur IA : consigne, vérification, nouvel essai, messages d'erreur. |
| `lib/vues/plan-svg.ts` | Dessin du plan 2D (écran et export). |
| `lib/vues/elevations.ts` | Calcul des façades et de la coupe. |
| `lib/export/ifc.ts` | Export IFC4 (écrit directement, fonctionne partout). |
| `lib/navigateur.ts` | Sauvegarde automatique et téléchargements. |
| `tests/` | Tests automatiques (voir plus bas). |
| `outils/` | Petits outils Python (IfcOpenShell) : vérifier un fichier IFC, ancien prototype. |
| `.devcontainer/` | Configuration de Codespaces (Node.js + Python installés automatiquement). |
| `package.json` | Liste des bibliothèques et des commandes `npm run …`. |
| `vercel.json` | Indique à Vercel qu'il s'agit d'une application Next.js. |

### Le modèle JSON en bref

```json
{
  "nom": "Ma maison",
  "niveaux": [{ "id": "niv-0", "nom": "Rez-de-chaussée", "altitude": 0, "hauteur": 2.7 }],
  "murs":     [{ "id": "mur-1", "niveauId": "niv-0", "debut": {"x": 0, "y": 0}, "fin": {"x": 5, "y": 0},
                 "epaisseur": 0.23, "hauteur": 2.7, "materiau": "parpaing", "typeId": "mur-parpaing-20-enduit",
                 "revetementGauche": {"id": "mural-peinture-couleur", "couleur": "#E8D9C0"} }],
  "portes":   [{ "id": "porte-1", "murId": "mur-1", "position": 1.5, "largeur": 0.9, "hauteur": 2.15, "allege": 0,
                 "materiau": "bois-iroko", "typeId": "porte-entree-pleine-90" }],
  "fenetres": [],
  "dalles":   [],
  "pieces":   [{ "id": "piece-1", "niveauId": "niv-0", "nom": "Séjour", "materiauSol": "sol-carrelage-60x60",
                 "contour": [{"x":0,"y":0}, {"x":5,"y":0}, {"x":5,"y":4}, {"x":0,"y":4}] }],
  "mobilier": [{ "id": "meuble-1", "niveauId": "niv-0", "catalogueId": "canape-3-places", "x": 2.5, "y": 3.4, "rotation": 0 }]
}
```

Conventions : mètres ; X vers l'**est**, Y vers le **nord** ; un mur est défini par son **axe** ;
la `position` d'une porte ou d'une fenêtre est la distance entre le début du mur et son **centre** ;
`revetementGauche` / `revetementDroite` = faces à gauche / à droite quand on va du début vers la fin du mur ;
un meuble est placé par son **centre**, `rotation` en degrés (à 0°, son dos est au nord).
Les projets de la version 1 (matériaux « brique », sol « parquet »…) sont convertis automatiquement à l'ouverture.

---

## 3 bis. Ajouter un élément au catalogue

Le catalogue est fait de **simples fichiers de données** dans le dossier `catalogue/` : pas besoin de
toucher au code. Chaque élément a un `id` (unique, en minuscules avec des tirets), un `nom` en français,
une `categorie` (qui devient un filtre dans la Bibliothèque), des dimensions par défaut, une couleur et
des propriétés `ifc`. Les `motsCles` (facultatifs) aident la recherche, `description` s'affiche dans les propriétés.

**Exemple : ajouter une table de 10 places** — dans `catalogue/mobilier.json`, copiez la table de 8 et modifiez-la :

```json
{
  "id": "table-10-places",
  "nom": "Table 10 places avec chaises",
  "categorie": "Salle à manger",
  "motsCles": ["repas", "grande table"],
  "forme": "table-8",
  "largeur": 2.8, "profondeur": 1.1, "hauteur": 0.75,
  "couleurs": { "principal": "#8B5A2B", "secondaire": "#6B4423" },
  "ifc": { "classe": "IfcFurniture", "typePredefini": "TABLE" }
}
```

- `forme` renvoie à une « recette » de `catalogue/formes.json` : quelques boîtes (`"t": "b"`) et cylindres
  (`"t": "c"`) décrits à une taille de référence `ref` (largeur, profondeur, hauteur), mis à l'échelle
  automatiquement, plus des traits facultatifs pour le symbole 2D (`plan`). Les couleurs `principal`,
  `secondaire`, `accent` viennent du meuble. Une nouvelle forme = une nouvelle recette dans ce fichier.
- **Type de mur** (`murs.json`) : liste des `couches` de la face droite vers la face gauche
  (`materiau` = un `id` de `materiaux.json`, `epaisseur` en mètres, `fonction` : structure, enduit, isolant,
  parement, finition ou air). L'épaisseur du mur est la somme des couches.
- **Porte / fenêtre** : `fonctionnement` (battant, coulissant, galandage, pliant, sectionnelle, basculante ;
  pour les fenêtres : battant, coulissant, oscillo-battant, fixe, soufflet, nacos, toit), `vantaux`, `protection`.
- **Sol / revêtement mural** : `couleur`, `motif` (carreaux, lames, uni, terrazzo, dalles…) et `format` en mètres.

Ensuite lancez `npm test` : si un élément est mal écrit (id en double, forme ou matériau inconnu, nombre
manquant), un message clair indique **quel fichier et quel élément** corriger. L'IA connaît
automatiquement les nouveaux éléments (le catalogue est résumé dans sa consigne).

## 3 ter. Créer un thème

- **Sans code** : page *Personnaliser mon espace* → choisissez des couleurs → « Enregistrer comme Mon thème »
  et/ou « Exporter le thème » (fichier .json à partager ; « Importer un thème » pour le recharger ailleurs).
- **Pour tout le monde** : ajoutez une entrée dans la liste `THEMES` de `lib/espace/themes.ts` :

```ts
{
  themeId: "sable", nom: "Sable", description: "Doux et lumineux.",
  couleurs: { fond: "#F5EFE3", panneau: "#FFFDF8", accent: "#B45309", accent2: "#0E7490", traits: "#3F3A33", grille: "#E7DDCB" },
  formes: "doux", rayon: 14, bordures: "fines", policeCotes: "normale",
},
```

Les couleurs des textes (sur les panneaux, sur l'accent…) sont **calculées automatiquement** pour rester lisibles.
`npm test` vérifie que chaque thème respecte les contrastes minimaux (4,5 : 1 pour le texte, 3 : 1 pour les traits).

---

## 4. Travailler sur le code (dans Codespaces, depuis Chrome)

**Ouvrir** : sur GitHub, bouton vert **Code** → onglet **Codespaces** → **Create codespace on main**
(ou reprenez celui qui existe). Tout s'installe tout seul. Le terminal est en bas de l'écran.

Les commandes, **une par une** :

```bash
npm install
```
→ Installe (ou met à jour) les bibliothèques. Nécessaire si `package.json` a changé.

```bash
npm run dev
```
→ Démarre l'application en mode « test ». Une fenêtre propose d'ouvrir le port **3000** :
cliquez sur **Ouvrir dans le navigateur**. Chaque modification de code s'affiche aussitôt.
**Ctrl+C** pour arrêter. (Sans clé GEMINI_API_KEY dans Codespaces, l'IA affiche « non configurée » : c'est normal.)

```bash
npm test
```
→ Lance les tests rapides (modèle, catalogue, changement de type, glisser-déposer, export IFC avec matériaux, thèmes).
Doit finir par « Tous les tests unitaires passent ».

```bash
npm run build
```
→ Construit la version finale, exactement comme Vercel. Si une erreur apparaît ici, Vercel échouera aussi.

```bash
git add .
```
→ Prépare tous les fichiers modifiés.

```bash
git commit -m "Décrivez ici votre changement"
```
→ Enregistre une version avec un message.

```bash
git push
```
→ Envoie sur GitHub. **Vercel redéploie automatiquement** le site en 1 à 2 minutes.

### Tests avancés (facultatif)

Le dossier `tests/` contient aussi un **faux serveur Gemini** (`faux-gemini.mjs`) qui simule les
réponses de l'IA, les quotas dépassés et les plans invalides, et un test complet dans un navigateur
(`e2e.cjs`, nécessite Playwright). Les instructions sont en tête de chaque fichier.

Pour vérifier un fichier IFC exporté (après l'avoir glissé dans Codespaces) :

```bash
python outils/verifier_ifc.py mon-projet.ifc
```
→ Compte les murs, portes… et vérifie la conformité à la norme IFC4.

---

## 5. Ce qui est simplifié dans cette version 1.3

- **Un seul niveau** (plain-pied). Le format prévoit déjà plusieurs niveaux.
- **Jonctions de murs** : chaque mur est prolongé d'une demi-épaisseur à ses extrémités pour fermer les angles (pas de calcul de jonction exact).
- **Surfaces** : calculées sur le contour de la pièce tel qu'il est dessiné (en général l'axe des murs), et non sur la surface habitable exacte.
- **Façades et coupe** : dessin en aplats (sans ombres ni perspective), algorithme simple « du plus loin au plus proche ».
- **Portes, fenêtres et meubles** : volumes simples (boîtes et cylindres), sans texture photo : c'est voulu, pour rester fluide sur un petit ordinateur.
- **Modèles 3D importés** : couleur unie (textures ignorées), gardés seulement dans le navigateur où ils ont été importés ; boîte englobante dans le plan, les façades et l'IFC.
- **Vérificateur** : règles de bon sens (dégagements, surfaces, accès), pas une vérification réglementaire complète (PMR, sécurité incendie…). Le « passage de 90 cm » est testé sur une grille de 5 cm. Les corrections automatiques déplacent ou retirent un meuble en dernier recours.
- **Cotations** : posées à la main (pas de cotation automatique) ; elles ne suivent pas les murs quand ceux-ci bougent.
- **Historique** : gardé pendant la session (il repart de zéro au rechargement de la page) ; la discussion génie civil et l'étude de sol ne sont pas concernées par Annuler.
- **Génie civil** : réponses indicatives de l'IA, PDF en texte simple (sans images ni tableaux), 6 types de propositions applicables.
- **Pas de toit ni d'escalier.**
- **Sauvegarde** uniquement dans le navigateur (et export .json manuel).

## 6. Feuille de route

- **V2** : plusieurs étages, toits, escaliers, cotations automatiques, sauvegarde en ligne (comptes utilisateurs), modèles 3D importés partagés entre ordinateurs.
- **V3** : planches PDF mises en page, nomenclatures (portes, fenêtres, surfaces), métrés automatiques, rendus réalistes.
- **V4** : vérification réglementaire plus poussée (accessibilité PMR, réglementation thermique, sécurité incendie), descente de charges détaillée.
