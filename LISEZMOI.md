# Ossature — atelier d'architecture piloté par l'IA (version 1)

**Ossature** est un logiciel d'architecture en ligne. On y conçoit un bâtiment
en 2D et en 3D, **à la main** ou **en le décrivant à l'IA**, qui est le moteur
de conception. Tout fonctionne dans le navigateur (Chrome), sans rien installer.

```
             ┌──────────────── le MODÈLE (JSON) : la seule source de vérité ────────────────┐
  vous  ──►  │ niveaux · murs · portes · fenêtres · dalles · pièces (dimensions en mètres)   │
  l'IA  ──►  └───────────────────────────────────────────────────────────────────────────────┘
                 │            │             │              │               │
              Plan 2D        3D         Façades          Coupe        Export IFC / PNG / SVG
```

Chaque vue est **calculée à partir du modèle** : modifier un mur dans le plan
met automatiquement à jour la 3D, les façades, la coupe et l'export IFC.

---

## 1. Utiliser Ossature

En haut de l'écran, deux **modes de travail** :

### Mode « Je dessine »

À gauche, les **outils** (la lettre entre parenthèses est le raccourci clavier) :

| Outil | Ce qu'il fait |
|---|---|
| **Sélection** (V) | Cliquez sur un élément pour voir et modifier ses propriétés. Glissez-le pour le déplacer, tirez ses poignées (bouts de mur, coins de pièce). Glisser dans le vide déplace la vue. |
| **Déplacer** (D) | Glissez directement un mur, une pièce, une porte ou une fenêtre. Quand un mur bouge, les murs et les pièces qui le touchent suivent. |
| **Mur** (M) | Cliquez le début puis la fin : les murs s'enchaînent. Double-clic, clic droit ou Échap pour arrêter. |
| **Porte** (P) / **Fenêtre** (F) | Cliquez sur un mur pour y poser une porte ou une fenêtre. |
| **Pièce** (R) | Cliquez les coins de la pièce, puis le premier point (ou double-clic / Entrée) pour la fermer. Son nom et sa surface s'affichent. |
| **Coupe** (C) | Cliquez deux points : la ligne de coupe A–A' apparaît et l'onglet « Coupe » s'ouvre. On regarde du côté des flèches. |
| **Supprimer** (X) | Cliquez sur un élément pour l'effacer. |

- **Annuler / rétablir** : boutons en haut, ou **Ctrl+Z** / **Ctrl+Y**.
- **Suppr** efface l'élément sélectionné.
- **Aimantation** (en bas) : les points s'accrochent à la trame de 10 cm, aux bouts des murs, et les murs à l'horizontale/verticale.
- **Molette** : zoom. Boutons **+ / − / ⤢** en haut à droite du plan.
- **Panneau de droite** : propriétés de l'élément choisi (longueur, épaisseur, hauteur, matériau…). Sans sélection : informations du projet et bouton « Créer la dalle de sol sous les murs ».
- **Demander à l'IA** (en bas à droite) : tapez une demande sur le plan en cours, par exemple
  « ajoute une fenêtre dans la chambre » ou « agrandis le salon de 2 m ». Si un élément est
  sélectionné, l'IA sait que « ce mur » ou « cette pièce » le désigne.

### Mode « L'IA conçoit »

1. Cliquez sur **L'IA conçoit**.
2. Décrivez le projet en français, par exemple :
   *« maison de plain-pied de 120 m², 3 chambres, salon ouvert sur la cuisine, 2 salles d'eau »*.
3. Cliquez sur **Concevoir le plan** (10 à 60 secondes).
4. L'IA dessine le plan complet puis vous rend la main en **mode vérification** (bandeau orange) :
   modifiez à la main avec les outils, ou redemandez à l'IA. « Refuser la proposition » revient au plan précédent.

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
- **Maquette IFC** (.ifc) : le format standard du BIM, lisible par les logiciels professionnels ;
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
| `app/page.tsx`, `app/layout.tsx` | La page web (elle affiche l'éditeur). |
| `app/globals.css` | L'apparence (couleurs, disposition, boutons). |
| `app/api/ia/route.ts` | La route serveur du moteur IA (`/api/ia`). |
| `components/Editeur.tsx` | L'application : modes, onglets, annuler/rétablir, sauvegarde, exports. |
| `components/Plan2D.tsx` | L'éditeur de plan 2D : outils, aimantation, souris. |
| `components/Vue3D.tsx` | La vue 3D (three.js). |
| `components/VuesElevation.tsx` | Les façades et la coupe. |
| `components/PanneauProprietes.tsx` | Le panneau des propriétés (à droite). |
| `components/PanneauIA.tsx` | Les zones de saisie pour l'IA. |
| `components/Icones.tsx` | Les icônes et le logo. |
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
                 "epaisseur": 0.2, "hauteur": 2.7, "materiau": "parpaing" }],
  "portes":   [{ "id": "porte-1", "murId": "mur-1", "position": 1.5, "largeur": 0.9, "hauteur": 2.1, "allege": 0, "materiau": "bois" }],
  "fenetres": [],
  "dalles":   [],
  "pieces":   [{ "id": "piece-1", "niveauId": "niv-0", "nom": "Séjour", "contour": [{"x":0,"y":0}, {"x":5,"y":0}, {"x":5,"y":4}, {"x":0,"y":4}] }]
}
```

Conventions : mètres ; X vers l'**est**, Y vers le **nord** ; un mur est défini par son **axe** ;
la `position` d'une porte ou d'une fenêtre est la distance entre le début du mur et son **centre**.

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
→ Lance les tests rapides (modèle, vues, export IFC). Doit finir par « Tous les tests unitaires passent ».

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

## 5. Ce qui est simplifié dans cette version 1

- **Un seul niveau** (plain-pied). Le format prévoit déjà plusieurs niveaux.
- **Jonctions de murs** : chaque mur est prolongé d'une demi-épaisseur à ses extrémités pour fermer les angles (pas de calcul de jonction exact).
- **Surfaces** : calculées sur le contour de la pièce tel qu'il est dessiné (en général l'axe des murs), et non sur la surface habitable exacte.
- **Façades et coupe** : dessin en aplats (sans ombres ni perspective), algorithme simple « du plus loin au plus proche ».
- **Portes et fenêtres** : modèles simples (un panneau, un cadre et une vitre).
- **Pas de toit, d'escalier, de cotations automatiques ni de mobilier.**
- **Sauvegarde** uniquement dans le navigateur (et export .json manuel).

## 6. Feuille de route

- **V2** : plusieurs étages, toits, escaliers, cotations, mobilier, sauvegarde en ligne (comptes utilisateurs).
- **V3** : planches PDF mises en page, nomenclatures (portes, fenêtres, surfaces), rendus réalistes, visite animée.
- **V4** : vérification des normes par l'IA (accessibilité PMR, surfaces minimales, réglementation thermique…).
