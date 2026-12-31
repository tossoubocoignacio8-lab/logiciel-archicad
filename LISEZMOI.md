# Ossature — atelier d'architecture piloté par l'IA (version 2 — 1.11)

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
              Plan 2D        3D         Façades          Coupe     Export IFC / PNG / SVG / PDF
```

Chaque vue est **calculée à partir du modèle** : modifier un mur dans le plan
met automatiquement à jour la 3D, les façades, la coupe et l'export IFC.

**Nouveau en version 1.2** : de vraies **bibliothèques d'éléments** (19 types de murs, 17 portes,
17 fenêtres, 20 matériaux, 21 sols, 14 revêtements muraux, 41 meubles, 19 objets de décoration)
qu'on glisse sur le plan, et un **espace de travail personnalisable** (5 thèmes, couleurs, disposition).

**Nouveau en version 1.3** :
- une **nouvelle barre d'outils** (colonne d'icônes, bulles avec raccourci, variantes par appui long ou clic droit),
  de nouveaux outils (**Cotation**, **Texte**, **Main**, **Zoom**, **Couper** — ex-« Rasoir » —, **Gomme**), copier/couper/coller
  et un panneau **Historique** (150 étapes nommées) ;
- une **IA minutieuse** : chaque plan est contrôlé par un **vérificateur géométrique** (chevauchements, fenêtres
  dans les murs extérieurs, dégagements, accès, surfaces…), corrigé automatiquement, puis renvoyé à l'IA
  si des erreurs restent ; un **rapport de vérification** s'affiche, et les erreurs sont entourées en rouge
  pendant que vous dessinez ;
- une **discussion génie civil** (fondations, béton armé, assainissement, métrés…) avec formulaire d'étude de sol ;
- du **mobilier du monde entier** (10 styles, 8 nouvelles catégories, 123 meubles au total), des filtres,
  un générateur de **meuble sur mesure** et l'**import de modèles 3D** (GLB / OBJ).

**Nouveau en version 1.4** :
- **plusieurs IA gratuites en relais** (NVIDIA, Groq, Z.ai, OpenRouter, Google Gemini) : si l'une est saturée
  ou épuisée, la suivante répond, sans que vous ayez rien à faire ;
- **« l'IA programme, le code dessine »** : l'IA ne renvoie plus de coordonnées, seulement un **programme** court
  (pièces, surfaces, orientation, meubles). Un **générateur écrit en code** dessine les murs, le couloir, les portes,
  les fenêtres et pose les meubles par règles : les plans sortent **sans erreur géométrique** ;
- **« Autre variante »** : 3 dispositions d'un même programme, sans nouvel appel à l'IA ; **« Comparer les variantes »** (1.10) : 3 ou 4 maisons vraiment différentes (compacte, en L, à patio, à étage ou de plain-pied), comparées côte à côte avec leur coût ;
- **« Importer un plan »** (1.11) : partir d'un plan existant — DXF, PNG, JPG ou PDF (scan, photo, croquis) — transformé en projet modifiable, avec lecture assistée par l'IA (sur accord) ;
- si **toutes les IA sont épuisées**, « L'IA conçoit » dessine quand même le plan à partir de votre texte ;
- une page **État des IA** (fournisseurs actifs ou épuisés, consommation du jour) et, sous chaque réponse,
  la mention discrète de l'IA qui l'a produite.

**Nouveau en version 1.5** :
- une **3D plus claire et plus nette** : arêtes soulignées, couleurs par matériau ou par catégorie (avec légende),
  vitrages transparents, soleil réglable (heure, jour, latitude ; Porto-Novo par défaut) avec ombres douces,
  vues rapides animées, **mode Visite** à la première personne, coupe animée, rayons X, mesure en 3D,
  trois niveaux de qualité choisis automatiquement (l'onglet « Plan + 3D » de cette version a été retiré en 1.7) ;
- des **mesures dans « Je dessine »** : règles graduées, guides, repère d'origine déplaçable, coordonnées du curseur,
  cotations automatiques (ensemble, chaînes, pièces), saisie au clavier de la longueur d'un mur, échelle et nord,
  menu **Affichage**, et export **PDF** du plan.

**Nouveau en version 1.7 — corrections suite aux premiers retours d'un testeur** (voir « Nouveautés 1.7 » plus bas) :
- **toutes les cotations** (inspirées de l'ISO 129-1) : 3 chaînes extérieures, cotes intérieures, ouvertures
  (« 120 × 125, all. 95 » et repère PO1/FE1), repères de niveau, HSP, quadrillage d'axes, escaliers, pentes,
  surfaces ; chaînes verticales sur façades et coupes ; toiture ; outil **Cotation (Q)** à 10 modes, cotes associatives ;
  réglages (unité, décimales, obliques ou flèches, taille du texte) ; menu **Affichage** par famille ; mêmes cotes
  dans le PDF et le DXF (calque **COTATIONS**), sans chevauchement ;
- l'onglet **Plan + 3D** est retiré ; l'outil Rasoir devient **Couper** (C) et l'outil Coupe devient **Ligne de coupe** (S) ;
- une planche **Normes, hypothèses et limites** : seules les règles réellement appliquées, avec leur valeur, la
  référence dont elles s'inspirent et leur niveau (appliquée, simplifiée, valeur par défaut indicative) ;
- des **prix sourcés et datés** : page **Bordereau des prix** (source, ville, date, import et export CSV),
  alertes (prix d'exemple, prix de plus de 6 mois), période et sources en tête du devis ;
- le **suivi du projet** : versions A, B, C… (« Créer une nouvelle version »), journal daté, repères de révision
  (triangle ou nuage), **Fiche de suivi** en tête du dossier avec les zones « Validé par », indice dans chaque cartouche,
  date, validité et indice du devis.

**Nouveau en version 1.8 — PROJET SUR UNE VRAIE PARCELLE** (voir « Ma parcelle » plus bas) :
- un onglet **Ma parcelle** : rectangle, polygone par côtés et angles, **coordonnées des bornes** du plan du géomètre,
  ou **levé DXF** (contour reconnu sur un calque, puis confirmé) ; surface calculée ; **Nord** à glisser ou en degrés ;
  voies (largeur, principale ou secondaire, parcelle d'angle), côtés mitoyens (construction en limite ou non),
  altitudes aux bornes, éléments existants (arbres, construction, puits, poteau, arrivées d'eau et d'électricité, servitude) ;
- des **règles d'implantation** (reculs, coefficient d'emprise au sol, hauteur, niveaux, distances de l'assainissement)
  marquées « Valeurs par défaut — à vérifier auprès de la mairie ou du règlement du lotissement », remplaçables ;
- l'IA reçoit le résumé de la parcelle, et le **générateur implante la maison** dans la zone constructible : entrée et
  accès véhicule côté voie, séjour orienté selon le Nord, jardin du côté dégagé, fosse et puisard aux bonnes distances,
  existants évités ; **variantes d'implantation sans IA** (près de la voie, au centre, en fond de parcelle, en limite) ;
  parcelle trop petite : message clair et **solutions** (réduire la surface, ajouter un niveau, construire en limite) ;
- **clôture** (parpaing enduit, claustra, grillage), **portail** et **portillon**, allée, stationnement, cour, terrasse,
  jardin : en 2D, en 3D et au métré (lot « Aménagements extérieurs ») ;
- la maison se **déplace et pivote** sur la parcelle, avec les **distances aux limites en direct** et des alertes
  immédiates (recul, emprise, assainissement) reprises au rapport de vérification ;
- dossier : **plan de situation, plan de masse et plan d'implantation** construits sur la vraie parcelle, avec les
  **coordonnées des angles du bâtiment dans le repère du géomètre** et leurs distances aux bornes pour le piquetage ;
  mention « DOCUMENT INDICATIF » tant que « Parcelle vérifiée par un géomètre » n'est pas cochée.

**Nouveau en version 1.6 — le DOSSIER COMPLET DE PLANS** (voir « Le dossier de plans » plus bas) :
- après **Valider le projet**, le bouton **Générer le dossier** produit **en code, sans IA** (donc gratuit et illimité)
  une trentaine de planches avec cartouche : situation, masse, implantation, niveaux au 1/50 et au 1/100 (meublés
  et non meublés), toiture, 4 façades, coupes, fondations, structure, électricité, plomberie, assainissement,
  revêtements, menuiseries, détails constructifs, perspectives 3D, tableau des surfaces, métré et devis en FCFA ;
- un **toit** simple au choix (terrasse, 1, 2 ou 4 pans, tôle ou dalle), visible aussi dans la 3D ;
- exports **PDF** (dossier complet ou planche par planche, vectoriel), **DXF** par planche (calques séparés),
  **XLSX / CSV** (tableaux) et **IFC enrichi** (toiture, structure indicative, canalisations, fosse) ;
- une **vérification automatique** avant export (textes qui se chevauchent, cotes illisibles, planches vides,
  éléments hors cadre) ; l'IA n'intervient que pour **rédiger la notice descriptive**, à la demande.

**Nouveau en version 2 — BÂTIMENTS À ÉTAGES** (voir « Étages, escaliers, toitures et éclairage » plus bas) :
- des **niveaux** (sous-sol, vide sanitaire, RDC, R+1… R+5 et plus, terrasse) avec altitude, hauteur d'étage,
  épaisseur de dalle et hauteur sous plafond calculée ; un **sélecteur de niveau** toujours visible en 2D, le
  niveau inférieur en **calque fantôme**, « Dupliquer », « + Au-dessus », « + En dessous » ;
- en 3D : **tous les niveaux**, **un niveau isolé** ou la **vue éclatée animée** ; un mode **Jour / Nuit** ;
- un catalogue d'**escaliers** (11 types, 4 matériaux, 4 revêtements) calculés automatiquement (marches, giron,
  Blondel, échappée) avec **trémie** et **garde-corps de trémie** créés tout seuls ;
- un catalogue de **garde-corps** (13 types, 9 usages), vérifiés : partout où l'on peut tomber de plus de 1 m,
  l'oubli est signalé en erreur ;
- des **toitures par parties** (9 formes dont multi-versants pour les plans en L avec noues et arêtiers,
  8 couvertures, terrasse accessible ou non, débords, gouttières, charpente indicative) ;
- un catalogue d'**éclairage** (10 luminaires intérieurs, 8 extérieurs) placé automatiquement et repris dans le
  **plan électrique** de chaque niveau ;
- des **pentes** : rampes PMR et de garage, terrain en pente (talus, murs de soutènement, terrassement au métré),
  flèches de pente dans les plans ;
- l'IA décrit le **nombre de niveaux**, les pièces de chaque niveau, l'escalier, la toiture, les balcons et
  l'éclairage ; le générateur en code **empile les niveaux** (escaliers et trémies alignés, structure continue,
  pièces d'eau superposées) ; façades, coupes, dossier, métré et IFC suivent tous les étages ;
- toutes les **valeurs réglementaires** sont des valeurs par défaut modifiables, réunies dans
  `catalogue/regles-construction.json` (et réglables projet par projet dans l'onglet Niveaux).

> Numérotation : ce que la demande appelait « V1.4 » (3D et mesures) est la version **1.5** de ce document,
> et la « V1.5 » (dossier de plans) est la version **1.6**. Cette version est la **V2** dans les deux cas.

Tout reste **léger** : le générateur dessine et meuble une maison de 150 m² en une demi-seconde environ
(un peu plus sur un petit ordinateur type Core i3), sans bibliothèque supplémentaire.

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
| **Cotation** | Q | Une barre de **10 modes** apparaît : alignée, horizontale, verticale (2 clics), chaîne et cumulée (clics successifs, Entrée pour finir), angulaire (3 clics), rayon et diamètre (centre puis point), niveau et surface (1 clic). Les points posés sur un mur ou une ouverture y restent **attachés** : la cote suit quand le mur bouge. |
| **Texte** | T | Un clic, puis tapez le texte (annotation sur le plan). |
| **Main** | H (ou Espace maintenu) | Déplace la vue. |
| **Zoom** | Z | Clic = zoom avant, Alt+clic = zoom arrière. |
| **Ligne de coupe** | S | « Tracer une ligne de coupe » : deux points, la ligne A–A' apparaît et l'onglet « Coupe » s'ouvre. |
| **Couper** | C | « Couper un mur en deux » : cliquez sur un mur (ou une cote), il est coupé en deux à cet endroit. Les ouvertures suivent leur morceau. |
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

### Mesures et repère dans « Je dessine » (nouveau en 1.5)

- **Règles graduées** en haut et à gauche du plan, en mètres. Les graduations s'adaptent au zoom
  (tous les 10 cm, 50 cm, 1 m, 5 m ou 10 m) et les chiffres restent lisibles. La position de la souris
  est marquée en direct sur les deux règles (petit trait de la couleur d'accent).
- **Guides** : glissez depuis une règle vers le plan pour créer une ligne de repère (depuis la règle du haut :
  guide horizontal ; depuis celle de gauche : guide vertical). Un guide se déplace en le faisant glisser
  (outil Sélection) et se supprime en le ramenant sur sa règle. Les points s'aimantent sur les guides.
- **Repère** : l'origine (0, 0) est marquée par l'axe X en rouge, l'axe Y en vert et un petit cercle.
  Les **coordonnées du curseur** (X et Y en mètres, 2 décimales) s'affichent en bas à gauche de l'écran.
  Menu **Affichage → Placer l'origine** : cliquez un point (par exemple l'angle du terrain) pour y mettre
  l'origine ; **Revenir au centre** la remet en (0, 0). Le même menu oriente le **nord** (en degrés).
- **Cotations automatiques** :
  - **cotes d'ensemble** : longueur et largeur totales du bâtiment, à l'extérieur du plan ;
  - **cotes détaillées** : chaîne de la longueur de chaque mur, et chaîne de la position des portes et fenêtres, sur chaque façade ;
  - **cotes des pièces** : longueur × largeur intérieures (entre les faces des murs) et surface utile, au centre de la pièce.
- **Mur de longueur exacte** : pendant le dessin d'un mur, sa longueur et son angle s'affichent près du curseur.
  Tapez une longueur au clavier (par exemple `4.50` ou `4,50`) puis **Entrée** : le mur est posé avec
  cette longueur exacte, dans la direction de la souris. Retour arrière corrige, Échap annule la saisie.
- **Échelle graphique et flèche du nord** en bas à gauche (le nord suit l'orientation choisie).
- **Grille à deux niveaux** : traits fins tous les 10 cm et traits marqués tous les mètres ; les traits fins
  s'estompent quand on dézoome.
- Menu **Affichage** (en haut à gauche du plan) : cases pour afficher ou masquer les règles, le repère,
  la grille, les cotes d'ensemble, les cotes détaillées, les cotes des pièces et les guides.
  Tout suit les couleurs du thème choisi.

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
  - **Importer un modèle 3D** (.glb, .gltf en un seul fichier, ou .obj ; **5 Mo au maximum** ; un fichier aux
    coordonnées illisibles est refusé avec un message). Cochez la case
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
   *« maison de plain-pied de 120 m², 3 chambres, salon ouvert sur la cuisine, 2 salles d'eau, meublée »*.
3. Cliquez sur **Concevoir le plan** (5 à 60 secondes en général).
4. Ce qui se passe :
   - l'IA lit votre demande et renvoie un **programme** : la liste des pièces et leurs surfaces, la façade du séjour
     et de l'entrée, le terrain s'il est donné, et les meubles de chaque pièce (identifiants du catalogue) ;
   - le **générateur** (`lib/generateur/`, du code, sans IA) dessine le plan : bande « jour » (entrée, séjour, cuisine)
     côté façade du séjour, **couloir** s'il y a au moins deux pièces de nuit, bande « nuit » (chambres, salle d'eau,
     bureau…), WC au bout du couloir ; murs extérieurs et cloisons, **portes** (entrée, couloir, pièces voisines),
     **fenêtres** uniquement dans les murs extérieurs (baie vitrée au séjour), dalle et sols ;
   - le **mobilier est posé par règles** : lit contre un mur plein, tête loin de la porte, 70 cm autour ; chevets de
     part et d'autre ; 90 cm de passage entre les portes ; débattement des portes libre ; cuisine le long des murs
     en partant d'un angle ; canapé face au meuble TV ; table près de la cuisine ;
   - le **vérificateur** et le **correcteur** de la V1.3 passent ensuite. L'IA n'est rappelée **qu'une fois**, et
     seulement si le programme est impossible à dessiner (par exemple s'il ne tient pas sur le terrain).
5. Le plan arrive en **mode vérification** (bandeau orange) avec son **rapport** à droite. Le bouton
   **Autre variante (2/3)** propose une autre disposition du même programme, **sans rappeler l'IA**
   (ordre des pièces inversé, pièces d'eau groupées, plan en miroir…). « Refuser la proposition » revient au plan précédent.

En mode « Je dessine », la zone **Demander à l'IA** modifie le plan en cours (« mets du carrelage 60×60 dans le
salon », « meuble la chambre 1 »…) : là, l'IA reçoit le plan (allégé) et le renvoie modifié, puis le correcteur passe.

**Sans IA** : si toutes les IA gratuites sont épuisées (ou si aucune clé n'est configurée), « L'IA conçoit » déduit
le programme de votre texte (surface, T1 à T6, nombre de chambres, studio, salles d'eau, cuisine ouverte, WC,
bureau, orientation, « meublé ») et dessine quand même le plan. Un message indique l'heure de retour des IA.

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
→ s'il reste des erreurs, elles sont **renvoyées à l'IA** avec leur liste précise (un seul tour, pour économiser
les quotas gratuits). L'onglet **Vérification** (2e onglet à droite) montre alors : ✓ les contrôles réussis,
⚠ les problèmes restants (cliquez dessus : le plan zoome sur l'endroit), et la liste des corrections faites
avec leur motif. Le bouton **Corriger automatiquement** relance les corrections du code.

En mode **Je dessine**, la vérification tourne en continu : les éléments en erreur sont **entourés en rouge**
sur le plan (survolez-les pour lire l'explication) et une pastille sur l'onglet Vérification en donne le nombre.
Les surfaces minimales n'y sont qu'un avertissement (un studio peut avoir moins de 18 m²).

### Respect de la surface demandée

Quand vous demandez une surface (« maison R+1 de 120 m² »), le générateur la respecte :

- **Interprétation** : sauf précision, c'est la **surface habitable totale, tous niveaux confondus**. Si vous
  écrivez « par niveau », « par étage » ou « chacun », c'est par niveau. Le rapport affiche l'interprétation
  retenue (« 120 m² habitables au total, soit environ 60 m² par niveau ») avec un bouton pour **basculer**
  sur l'autre interprétation (le plan est redessiné).
- **Mesure** : surface habitable = surface intérieure des pièces, entre les faces des murs. Elle ne compte pas
  l'emprise des escaliers (ni la trémie à l'étage), le garage, les terrasses et balcons.
- **Tolérance** : de −5 % à +10 % de la cible. Sinon, le générateur réessaie en code avec une autre emprise ou
  disposition (sans rappeler l'IA) et, en dernier recours, signale l'écart dans le rapport.
- **Circulations** (couloirs, paliers, dégagements) : couloir de 1,00 m entre cloisons, arrêté à la dernière
  pièce desservie (jamais sur toute la largeur du bâtiment) ; objectif sous 12 à 15 % de la surface habitable.
- Les pièces sont bornées par des **surfaces de référence** : chambre 9 à 14 m², séjour 18 à 30 m², cuisine 8 à
  12 m², salle d'eau 4 à 6 m², WC 1,2 à 2 m². Une « pièce polyvalente » n'est ajoutée que s'il reste vraiment
  de la place (au moins 7 m²) une fois les pièces à leur maximum.
- Le rapport (bloc **Surfaces**) donne la surface habitable par niveau et totale, l'écart à la cible en %, et la
  part des circulations en %. Le **tableau des surfaces du dossier** utilise exactement le même calcul.
- **Ce que vous écrivez prime sur l'IA** : seule une surface écrite dans la demande devient une cible (une surface
  « estimée » par l'IA n'est jamais annoncée comme « surface demandée ») ; le nombre de chambres écrit (« 4 chambres »,
  ou T3 = 2 chambres, F4 = 3 chambres, studio = 0) est appliqué même si l'IA en propose un autre, et le message le
  signale (« 2 chambres comme demandé (l'IA en proposait 3) ») ; « avec balcon », « en L », « toiture-terrasse » et
  « pente de 8 % » sont gardés même si l'IA répond autrement.
- Ces valeurs se changent dans `catalogue/regles-construction.json` (section `surfaces`) ou pour un seul projet
  (règles du projet : `surfaces.chambreMax`, `surfaces.toleranceMoins`, `surfaces.circulationsMax`…).

Résultats de référence (tests automatiques `tests/surfaces.ts`, variante 1) :

| Demande | Cible | Obtenu par niveau | Total | Écart | Circulations | Erreurs |
|---|---|---|---|---|---|---|
| Studio de 30 m² | 30 m² | 30,3 | 30,3 m² | +1,0 % | 0 % | 0 |
| T3 de 70 m² | 70 m² | 71,8 | 71,8 m² | +2,6 % | 10,4 % | 0 |
| R+1 de 120 m² (au total) | 120 m² | 61,8 + 61,2 | 123,0 m² | +2,5 % | 12,9 % | 0 |
| R+1 de 120 m² par niveau | 240 m² | 124,0 + 123,8 | 247,8 m² | +3,3 % | 11,0 % | 0 |
| R+2 de 200 m² | 200 m² | 68,7 + 68,9 + 68,9 | 206,5 m² | +3,3 % | 14,2 % | 0 |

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

- **Plan 2D** : noms des pièces et surfaces en m², règles, cotes (voir plus haut).
- **3D** : la maquette en volume (détails ci-dessous).
- (L'ancien onglet **Plan + 3D** a été retiré en 1.7 ; un projet ou un lien qui s'ouvrait dessus s'ouvre sur le Plan.
  Passer du Plan à la 3D est instantané : la 3D reste chargée une fois ouverte.)
- **Façades** : nord, sud, est et ouest, générées depuis le modèle, avec les **repères de niveaux** à droite
  (±0,00, altitude et nom de chaque étage, sommet).
- **Coupe** : selon la ligne tracée avec l'outil Ligne de coupe (mêmes repères de niveaux).

### La vue 3D (nouveau en 1.5)

**Navigation** (caméra fluide, avec inertie) :

| Geste | Action |
|---|---|
| Glisser (clic gauche) | Tourner autour du bâtiment |
| Clic droit + glisser, ou Maj + glisser | Déplacer la vue |
| Molette | Zoomer **vers le curseur** |
| Clic sur un élément | Le sélectionner (contour coloré) ; ses propriétés s'affichent à droite, et il est aussi sélectionné en 2D |
| Survol | L'élément sous la souris s'éclaire légèrement |

**Vues rapides** (barre en haut à gauche, avec transition animée) : **3D** (isométrique), **Dessus**,
façades **N**, **S**, **E**, **O** (nommées d'après le haut du plan), et **Recentrer**.

**Mode Visite** (bouton « Visite ») : on marche dans la maison à hauteur des yeux (1,60 m), sans traverser les murs
(on passe par les portes).

| Touche | Action |
|---|---|
| Z / W ou ↑ | Avancer |
| S ou ↓ | Reculer |
| Q / A et D | Pas de côté |
| ← / → | Tourner |
| Maj (maintenue) | Aller plus vite |
| Glisser la souris | Regarder autour de soi |
| Échap | Quitter la visite |

**Outils d'affichage** (colonne en haut à droite) :
- **Toit** : affiche ou masque le toit et les plafonds (masqués par défaut pour voir l'intérieur) ;
- **Coupe** : plan de coupe animé, horizontal (hauteur) ou vertical, qu'on fait glisser avec le curseur ;
- **Rayons X** : murs semi-transparents pour voir le mobilier (un clic sélectionne alors les meubles à travers les murs) ;
- **Mobilier** : affiche ou masque les meubles ;
- **Mesurer** : cliquez deux points, la distance s'affiche (en mètres, au centimètre) ;
- **Soleil** : jour, heure et latitude. Le soleil est calculé pour **Porto-Novo (Bénin)** par défaut ; ses ombres
  servent à étudier l'ensoleillement et les protections solaires. Le nord du plan (menu Affichage du plan) est pris en compte ;
- **Réglages** : qualité d'affichage et couleurs.

**Lisibilité** : toutes les arêtes sont soulignées par un trait fin (foncé sur les thèmes clairs, clair sur les
thèmes sombres). Deux colorations : **Matériaux réels** (couleur et rugosité de chaque matériau : béton,
parpaing enduit, bois, carrelage, tôle…) ou **Par catégorie** (murs porteurs, cloisons, dalles, sols,
menuiseries, vitrages, mobilier, toit). La **légende** repliable (en bas à gauche) explique les couleurs.
Les vitrages sont transparents avec un léger reflet.

**Qualité d'affichage** (Réglages) :

| Niveau | Ce qui est affiché | Pour qui |
|---|---|---|
| **Basse** | Arêtes, couleurs, anticrénelage, résolution 1× ; pas d'ombres ni de reflets | Ordinateurs modestes, téléphones, rendu sans carte graphique |
| **Moyenne** | + ombres douces du soleil, reflets légers, résolution jusqu'à 1,25× | Portables à carte graphique intégrée (Core i3/i5) |
| **Haute** | + occlusion ambiante (coins plus réalistes), ombres plus fines, résolution jusqu'à 2× | Cartes graphiques dédiées |
| **Automatique** (par défaut) | Choisie d'après la carte graphique ; **baisse toute seule** si l'image passe sous 30 images/s | — |

Pour rester fluide, la 3D n'est redessinée **que quand quelque chose bouge** ; les éléments d'une même
catégorie sont fusionnés en un seul objet et les meubles répétés sont « instanciés » (une seule géométrie
pour toutes les chaises identiques). Le panneau Réglages affiche le nombre d'images par seconde et d'appels de dessin.

### Valider le projet

Le bouton **Valider le projet** passe le projet en **lecture seule** et lance une animation de
caméra autour du bâtiment (base de la future visite 3D). « Reprendre la modification » le déverrouille.

### Le dossier de plans (nouveau en 1.6)

**Mention sur toutes les planches.** Chaque planche (plans, façades, coupes, perspectives, tableaux…) porte en
petit, au-dessus du cartouche : « Projet généré par Ossature — à faire vérifier et viser par un architecte avant
toute utilisation ». La grande mention « DOCUMENT INDICATIF » reste sur les planches techniques, les métrés et le devis.

**Principe.** L'IA a produit le programme, vous avez validé le modèle : **tous les plans et vues du dossier sont
calculés en code à partir de ce modèle unique** (aucun appel à l'IA, gratuit et illimité). Modifier le modèle
(un mur, une fenêtre, le toit, le terrain…) **régénère tout le dossier**. L'IA ne sert qu'à rédiger la notice
descriptive, et seulement si vous cliquez sur « Rédiger avec l'IA » (une seule requête).

**Utilisation.** Validez le projet, puis cliquez sur **Générer le dossier** (ou ouvrez l'onglet **Dossier**).
À gauche : les pièces à inclure (toutes cochées par défaut), les réglages, la liste des planches, la vérification,
les prix, la notice et les exports. À droite : l'aperçu de la planche ouverte (◀ ▶, zoom, Ctrl + molette).
**Glissez une étiquette ou une cote** pour la déplacer si elle en gêne une autre : le déplacement est gardé dans
le projet et réappliqué à chaque régénération. Une barre de progression s'affiche pendant la génération
(environ 1 s pour les 31 planches, plus quelques secondes la première fois pour les perspectives 3D).

**Les pièces du dossier** (chaque planche a son cartouche : projet, maître d'ouvrage, adresse, titre, numéro,
échelle, date, indice, auteur, visas architecte et ingénieur ; l'index des planches est en première page) :

| N° | Planche | Contenu |
|---|---|---|
| 00 | Page de garde et index | caractéristiques du projet, perspective, liste des planches |
| A01 | Plan de situation | schéma de localisation : voie, terrain, adresse, repères saisis |
| A02 | Plan de masse (1/200 ou 1/500) | parcelle, bâtiment, cotes aux limites et reculs, accès, portail, clôture, Nord, emprise et surfaces |
| A03 | Plan d'implantation | coordonnées des angles (et des axes des murs) par rapport à la borne B1, diagonales de contrôle, pour le piquetage |
| A04 à A07 | Plans de niveaux au 1/50 et au 1/100, non meublés et meublés | murs hachurés, ouvertures, sens d'ouverture des portes, cotes d'ensemble et chaînes de cotes, cotes intérieures, noms et surfaces des pièces, HSP, hauteurs d'allège, traits de coupe |
| A08 | Plan de toiture | pans, pentes, sens d'écoulement, faîtage, gouttières, descentes d'eaux pluviales, acrotères (terrasse) |
| A09 à A12 | Façades Nord, Sud, Est, Ouest (1/50) | niveaux (±0,00, TN, égout, acrotère, faîtage), hauteurs cotées, matériaux repérés |
| A13, A14… | Coupes A-A (longitudinale) et B-B (transversale), placées automatiquement là où elles coupent le plus d'ouvertures, plus la coupe tracée dans l'onglet Coupe | murs coupés hachurés, dallage, hérisson, semelles, longrines, toiture, niveaux, HSP, épaisseurs |
| T01 | Plan de fondations | semelles filantes (SF1…) et isolées, dimensions prédimensionnées selon le sol de l'« Étude de sol », coupe type |
| T02 | Plan de structure | poteaux (P1…), chaînages (PO1…), longrines, linteaux (L1…), dalle, nomenclature avec armatures |
| T03 | Plan électrique | points lumineux, interrupteurs, prises, prises spécialisées (cuisine, climatisation), tableau, légende, circuits |
| T04 | Plan de plomberie | arrivée d'eau, EF / EC, évacuations EU / EV avec diamètres indicatifs, regards |
| T05 | Plan d'assainissement | fosse septique dimensionnée selon le nombre d'occupants, puisard, épandage ou réseau, regards |
| F01 | Plan des revêtements | sol et murs de chaque pièce (types du catalogue), légende |
| F02, F03 | Plan et tableau des menuiseries | repères PO1, FE1…, type, dimensions, allège, matériau, quantité, pièces ; élévations types |
| F04 | Détails constructifs types (1/20) | pied de mur et fondation, appui de fenêtre, égout de toiture ou acrotère, seuil de porte d'entrée |
| D01 | Perspectives 3D | 3 vues extérieures et 2 intérieures (séjour, cuisine), capturées depuis la vue 3D |
| D02 | Tableau des surfaces | surface habitable et surface de plancher par pièce, par niveau et au total |
| D03… | Métré quantitatif | terrassements, fondations, maçonnerie (m², nombre d'agglos ou de BTC), béton (m³ par ouvrage), acier (kg), toiture, menuiseries, électricité, plomberie, enduits, revêtements, peinture |
| D05… | Devis estimatif (FCFA) | prix unitaires, sous-totaux par lot (gros œuvre, toiture, menuiserie, électricité, plomberie, finitions), imprévus 10 %, total |
| D07 | Notice descriptive | texte généré à partir du modèle, ou rédigé par l'IA à la demande, modifiable |

**Mise en page.** Formats A4, A3 (par défaut) et A1, portrait, paysage ou automatique ; l'échelle la plus adaptée
(1/20, 1/50, 1/100, 1/200 ou 1/500) est choisie pour chaque planche, et le format est agrandi (avec une remarque)
si un plan ne tient pas. Traits normalisés (épais pour les murs coupés, fins pour les éléments vus, tirets pour
les éléments cachés), hachures des matériaux coupés, symboles d'architecture, échelle graphique et Nord.

**Terrain, toit, assainissement.** Dans « Terrain et implantation » : dimensions de la parcelle, côté de la rue,
adresse, ville, repères, « implantation vérifiée par un géomètre » (sinon le plan de masse porte la mention
indicative). Sans saisie, une parcelle par défaut est dessinée autour du bâtiment. Dans « Toiture,
assainissement » : toit-terrasse, 1, 2 ou 4 pans, tôle bac acier ou dalle, pente ; fosse + puisard, fosse +
épandage ou réseau ; nombre d'occupants (sinon 2 par chambre).

**Modifier les prix du devis.**
- **Pour ce projet seulement** : onglet Dossier → « Prix unitaires (devis) » ; les prix modifiés apparaissent en
  couleur et sont enregistrés dans le projet ; « Revenir aux prix par défaut » les efface.
- **Pour tous les projets** : modifiez le champ `prix` dans `catalogue/prix.json` (un élément par ouvrage : `code`,
  `lot`, `designation`, `unite`, `prix` en FCFA). Ne changez pas le `code` : il relie le prix au métré.
  Les valeurs fournies sont **prudentes et à mettre à jour** avec les prix du marché local.

**Exports** (bloc « Exports ») : PDF du dossier complet ; PDF de la planche ouverte ; DXF de la planche (unités :
millimètres réels, calques MURS, OUVERTURES, COTES, TEXTES, MOBILIER, RESEAUX, STRUCTURE, HACHURES, TERRAIN,
TOITURE, AXES, CADRE, CARTOUCHE, à reprendre dans AutoCAD ou tout logiciel de DAO) ; tableaux en XLSX (une
feuille par tableau) ou en CSV ; IFC enrichi (IfcRoof, IfcColumn, IfcBeam, IfcFooting, IfcPipeSegment, IfcTank).
Avant chaque export, la **vérification automatique** signale les textes qui se chevauchent, les cotes illisibles,
les planches vides et les éléments hors cadre (cliquez sur un problème pour ouvrir la planche et voir l'étiquette en rouge).

**Limites : documents INDICATIFS.** Les planches techniques (fondations, structure, électricité, plomberie,
assainissement), les détails, le métré et le devis portent la mention **« DOCUMENT INDICATIF — À FAIRE VALIDER PAR
UN ARCHITECTE ET UN INGÉNIEUR QUALIFIÉS AVANT TOUTE EXÉCUTION »**, comme le plan de masse tant que l'implantation
n'est pas vérifiée. Le prédimensionnement repose sur des charges forfaitaires et des ratios courants (béton,
acier, agglos) ; les réseaux sont des tracés de principe ; les prix sont des estimations. Rien ne remplace l'étude
d'un bureau d'études, un permis de construire et le contrôle d'un professionnel.

Exemple : `docs/essais/dossier-T3-type.pdf` (dossier complet du T3 type, 31 planches A3).

### Nouveautés 1.7 : cotations, normes, prix et suivi

**Cotations.** Le moteur de cotation (lib/cotation) pose les cotes en évitant les noms de pièces, les meubles et
les autres textes ; un texte qui ne trouve pas de place est omis plutôt que de chevaucher. Familles :

| Famille | Ce qui est coté |
|---|---|
| Extérieures | 3 chaînes par façade : ouvertures et trumeaux, décrochements et murs, longueur totale |
| Intérieures | chaînes à travers les pièces : épaisseurs des murs et distances libres |
| Ouvertures | « largeur × hauteur, all. allège » en cm et repère encadré (PO1, FE1… comme le tableau des menuiseries) |
| Niveaux | repères ± 0,00 (sol fini du RDC), seuils extérieurs (− 0,15), rampes |
| HSP | hauteur sous plafond dans chaque pièce |
| Axes | quadrillage des murs porteurs (A, B, C… / 1, 2, 3…) et chaîne des entraxes |
| Escaliers | ligne de foulée, flèche de montée, « N marches · h × g » |
| Pentes | rampes et pentes d'écoulement des dalles |
| Surfaces | surface de chaque pièce et « Surface habitable du niveau » |
| Manuelles | cotes posées avec l'outil Q |

Façades : chaîne verticale terrain → niveaux → égout → faîtage, et sol → allège → linteau → plafond. Coupes : chaîne
des niveaux, égout et hauteur totale. Toiture : longueur de chaque versant et rampant. Plan de masse et plans
techniques : cotes d'ensemble et axes. Réglages (unité m ou cm, décimales, obliques ou flèches, taille du texte)
dans le projet (`cotation`). Menu **Affichage** : une case par famille.

**Normes et hypothèses.** L'inventaire des règles est dans `catalogue/normes-hypotheses.json` (modifiable : on y
ajoutera les références béninoises). Chaque règle donne sa valeur ou sa formule (lue dans les règles du projet),
la référence dont elle s'inspire et son niveau de conformité. La planche « Normes, hypothèses et limites » reprend
les hypothèses du projet (sol, charges, matériaux, zone) et se termine par : « Ces règles simplifiées ne constituent
pas une note de calcul. Une note de calcul doit être établie et signée par un ingénieur qualifié. » Les planches
techniques, le métré et le devis y renvoient dans leur cartouche (« Voir planche Normes et hypothèses (D…) »).

**Prix.** Onglet Dossier → **Bordereau des prix** : chaque prix porte sa valeur en FCFA, son unité, sa source, la ville
et la date du relevé. Les prix du catalogue sans source sont marqués « Prix d'exemple, non vérifiés » et datés de la
création du fichier. **Exporter en CSV** / **Importer un CSV** (colonnes `code;prix;source;ville;date`, séparateur « ; »,
dates JJ/MM/AAAA ou AAAA-MM-JJ). Alertes : prix d'exemple encore utilisés, prix de plus de 6 mois (seuil réglable).
Le devis affiche la source et la date de chaque ligne, et en tête « Prix relevés entre le … et le … Sources : … »,
sa date, sa validité (3 mois par défaut, réglable) et l'indice.

**Correctif 1.7.1 (bordereau).** Chaque saisie du bordereau est enregistrée tout de suite dans le projet (à la
sortie du champ, ou après 0,6 s de pause de frappe), et la ligne affiche « ✓ Enregistré ». L'enregistrement est
calculé sur l'état courant du projet : une régénération du dossier, une réponse de l'IA ou deux saisies très
rapprochées ne peuvent plus s'écraser. La régénération attend 1,2 s après la dernière frappe, et le tableau du
bordereau n'est pas redessiné quand elle se termine : un champ en cours de saisie n'est jamais réinitialisé.
Recharger ou fermer la page juste après une saisie ne la perd pas. La planche « Normes, hypothèses et limites »
commence par : « Références françaises et européennes utilisées par défaut. Les règles applicables au Bénin restent
à vérifier et à compléter. »

**Correctif 1.7.2 (historique).** Les prix du bordereau ne passent plus par l'historique Annuler / Rétablir du plan :
Ctrl+Z dans le plan n'annule que le dessin (150 étapes de dessin, jamais chassées par le bordereau) et ne touche
pas aux prix. Le panneau Historique montre les modifications de prix regroupées par séance de saisie (sans quitter
le bordereau, moins de 30 s entre deux saisies) : « Bordereau : N prix modifiés ». Le bordereau a son propre bouton
**Annuler la dernière modification de prix**. Le journal de suivi garde chaque changement de prix séparément, avec la
date, l'heure, l'ancienne et la nouvelle valeur ; il n'est jamais effacé par une annulation du plan.

**Suivi.** Onglet Dossier → **Suivi du projet** : « Créer une nouvelle version » fige la version en cours (indice, date
et heure, description, auteur, résultat de la vérification, dates des prix) et passe à l'indice suivant (A → B → C…).
Les murs, portes, fenêtres et pièces modifiés depuis la dernière version figée portent un **repère de révision**
(triangle avec l'indice, ou nuage, au choix). Le **journal** garde les actions importantes (génération par l'IA,
variantes, corrections automatiques, validation, versions, import des prix, visas) avec la date et l'heure. La
**Fiche de suivi**, en tête du dossier, reprend l'historique des versions, la vérification de chaque version, les
dates des prix, les zones « Validé par » (nom, qualité, date, signature) de l'architecte, de l'ingénieur et du client,
et le journal.

### Ma parcelle (nouveau en 1.8)

L'onglet **Ma parcelle** (en haut, entre « Je dessine » et « L'IA conçoit ») décrit le terrain **avant** la conception.
Le panneau de gauche se lit de haut en bas :

1. **Forme et surface** — *Rectangle* (largeur de façade × profondeur) ; *Côtés et angles* (longueur de chaque côté et
   angle intérieur, l'écart de fermeture est affiché) ; *Coordonnées des bornes* (X, Y de chaque borne, telles qu'elles
   figurent sur le plan du géomètre ; les bornes restent dans ce repère) ; *Levé DXF* : Ossature lit les polylignes
   fermées et les lignes chaînées, propose en premier le contour posé sur un calque au nom évocateur (`PARCELLE`,
   `LIMITE`, `CADASTRE`, `BORNES`, `CONTOUR`…) et attend votre **confirmation**. La surface est calculée et affichée.
2. **Orientation** — faites glisser la flèche du cercle, ou saisissez l'angle du Nord (0° = haut du plan du géomètre).
   L'orientation des pièces et les ombres de la 3D en dépendent.
3. **Côtés** — pour chaque côté (B1–B2, B2–B3…) : voie, mitoyen ou libre ; largeur de la voie, voie principale ou
   secondaire (deux voies = parcelle d'angle) ; « construire en limite » sur un côté mitoyen si le règlement l'autorise.
4. **Relief** — altitude de chaque borne (le terrain en pente de la V2 en est déduit).
5. **Éléments existants** — arbre à garder, construction existante (à garder ou à démolir), puits, poteau électrique,
   arrivée d'eau (par exemple SONEB), arrivée d'électricité (par exemple SBEE), servitude de passage.
6. **Règles d'implantation** — reculs sur voie (principale, secondaire) et sur limites séparatives, construction en
   limite, coefficient d'emprise au sol, hauteur et nombre de niveaux maximaux, distances de la fosse septique et du
   puisard aux limites, au bâtiment et au puits, longueur maximale de vidange. Ce sont des **valeurs par défaut — à
   vérifier auprès de la mairie ou du règlement du lotissement** : aucune n'est une valeur officielle pour le Bénin.
   Chaque ligne indique sa provenance (« valeur par défaut » ou « saisie par l'utilisateur ») et ↺ la remet par défaut.
7. **Aménagements extérieurs** — clôture (hauteur, matériau), nombre de places de stationnement, volumes voisins en 3D,
   « Placer les aménagements automatiquement ». Chaque aménagement se déplace aussi à la main sur le plan 2D.
8. **Implantation de la maison** — orientation préférée du séjour, bilan (surface de la parcelle, zone constructible,
   emprise, coefficient d'emprise, espaces libres), **distances aux limites en direct**, alertes, **variantes
   d'implantation** (sans nouvel appel à l'IA), rotation (±1°, ±5°, ±90°) et la case **Parcelle vérifiée par un géomètre**.

Le bouton **Concevoir la maison sur cette parcelle** ouvre « L'IA conçoit » : la demande envoyée à l'IA contient le
résumé de la parcelle (dimensions, surface, orientation, voie, zone constructible, existants). L'IA renvoie le
programme ; **le générateur en code** dessine la maison à la taille de la zone constructible et l'implante :
entrée principale et accès véhicule du côté de la voie, séjour orienté selon le Nord (ou votre choix), jardin du côté
le plus dégagé, fosse septique et puisard aux distances réglées et à portée de la voie pour la vidange, arbres et
constructions gardés évités. Si le programme ne tient pas, un encadré le dit et propose des solutions en un clic :
réduire la surface (moins de chambres), ajouter un niveau, ou construire en limite si c'est autorisé.

Sur le plan 2D, la parcelle apparaît sous le dessin : contour, bornes numérotées, zone constructible en pointillés,
voie, longueur des limites, flèche du Nord, clôture et aménagements. Dans l'onglet Ma parcelle, **glissez la maison**
pour la déplacer : les distances aux limites et à la voie se mettent à jour, en rouge si un recul n'est pas respecté.
La 3D montre la parcelle avec son relief, la voie, la clôture, le portail, les aménagements et, en option, des
volumes voisins simplifiés. Le dossier (onglet Dossier) construit le **plan de situation**, le **plan de masse**
(tableau : surface de la parcelle, emprise au sol, coefficient d'emprise, espaces libres, reculs mesurés) et le
**plan d'implantation** (coordonnées X, Y des angles A, B, C… dans le repère du géomètre, distances aux deux bornes les
plus proches, diagonale de contrôle) ; la planche « Normes, hypothèses et limites » reprend les règles d'implantation
utilisées et leur provenance. Captures : `docs/essais/v1.8-*.png`.

### Conception adaptée au Bénin et au climat tropical (nouveau en 1.9)

Ossature conçoit désormais pour un **climat chaud et humide**. Les règles sont dans
`catalogue/regles-construction.json` (groupe `climat`) et se modifient dans le panneau **Niveaux › Règles** ; ce sont des
**valeurs par défaut — à vérifier** selon la ville et le site, aucune n'est officielle :
vents dominants du **Sud-Ouest** (225°), débord de toiture **80 cm**, sol fini **20 cm** au-dessus du terrain, baies de
**1,20 m** au plus à l'Est et à l'Ouest, **25 %** au plus des vitrages à l'Est et à l'Ouest, trottoir périphérique de
80 cm en pente de 2 %, averse de calcul de 150 mm/h, 1 cm² de descente par m² de toiture, faux plafond, isolation et
ventilation des combles sous la tôle.

- **Climat du projet** (panneau Niveaux › Climat) : ville (Porto-Novo par défaut ; Cotonou, Abomey-Calavi, Ouidah,
  Lokossa, Abomey, Bohicon, Parakou, Djougou, Natitingou, Kandi, Malanville — liste dans `catalogue/villes.json`),
  direction des vents dominants, trottoir. La liste des espaces extérieurs du projet s'y trouve aussi (✕ pour en retirer un).
- **Ventilation traversante** : le générateur ouvre les pièces principales sur deux façades opposées (ou en angle),
  dans l'axe des vents quand c'est possible ; sinon une **porte à imposte** et un **claustra** sur le dégagement
  font circuler l'air. Le rapport dit, pièce par pièce, « ventilation traversante : oui / non ».
- **Protection solaire** : près de l'équateur le soleil de midi est presque vertical (le débord protège) ; ce sont les
  soleils bas du matin et du soir qui frappent l'Est et l'Ouest. Les baies y sont réduites et reçoivent un
  **brise-soleil** ; les fenêtres Nord et Sud un **auvent** ; une **varangue** devant une façade la protège aussi.
- **Pluie** : débord de 80 cm, gouttières, descentes dimensionnées (diamètre conseillé affiché), sol surélevé,
  trottoir en pente autour de la maison.
- **Toiture en tôle** : faux plafond, isolation et ventilation des combles proposés par défaut (et comptés au métré).
- **Score « Confort climatique »** sur 100 (ventilation 40, protection solaire 35, pluie 25), expliqué dans le rapport
  de vérification, avec des conseils d'amélioration. Trois contrôles s'ajoutent (ventilation, protection solaire, pluie) :
  ce sont des conseils, jamais des erreurs bloquantes.
- **Étude d'ensoleillement** (3D › Soleil) : boutons Équinoxe / Solstice de juin / Solstice de décembre, heures types
  (8 h à 17 h 30), choix de la ville, et tableau des heures de soleil direct par façade (dont soleil bas).

**Pièces et espaces courants au Bénin** (tous optionnels, compris dans le texte, le texte explicite reste prioritaire —
« sans véranda » est respecté) : varangue ou véranda, cuisine extérieure (« cuisine dehors »), aire de lavage et de
séchage, magasin (réserve), buanderie, **salon de réception** séparé du séjour, douche et WC visiteurs ou extérieurs,
logement de gardien, **guérite**, **boutique** sur la rue (au rez-de-chaussée, avec sa propre porte sur la rue ; avec
« logement à l'étage », le logement monte au R+1), citerne, château d'eau, forage, groupe électrogène, panneaux
solaires. Les espaces extérieurs (`catalogue/annexes.json`) sont dessinés en 2D et en 3D, comptés au métré, et se
trouvent dans la bibliothèque (onglet **Extérieurs**) : glissez-les sur le plan, puis glissez-les pour les ajuster.
Placement automatique : varangue devant le séjour (côté jardin ou côté voie si demandé), cuisine extérieure et aire de
lavage côté service, guérite près du portail en limite de voie, équipements au fond de la parcelle.
Dans la bibliothèque, le filtre **☀ Adapté au climat** met en avant les BTC, les claustras béton, les enduits clairs à
la chaux et les portes à imposte.

**Fin des pièces polyvalentes non demandées** : s'il reste de la place, le générateur agrandit d'abord le séjour, puis
la cuisine, puis ajoute un magasin d'environ 6 m² (un seul par niveau) ; un bureau ou une « pièce polyvalente » n'est
dessiné que si la demande le cite. La surface reste dans la tolérance (−5 % à +10 %).

**Sur une parcelle**, en orientation « auto », le séjour regarde de préférence le Nord ou le Sud (celui qui reçoit les
vents dominants) ; une boutique place la façade de jour côté rue. Si la forme de la parcelle impose des façades
principales à l'Est et à l'Ouest, un avertissement le dit et les fenêtres y sont réduites et protégées.
Captures : `docs/essais/v1.9-*.png`.

### Variantes et comparaison (nouveau en 1.10)

À partir d'une même demande (et de la même parcelle si elle est saisie), l'onglet **Variantes** propose **3 ou 4
maisons vraiment différentes**, pas seulement décalées. Le programme rendu par l'IA est réutilisé : les variantes
sont dessinées par le **générateur en code, sans aucun nouvel appel à l'IA** (aucune famille n'a besoin d'un autre
programme : la forme et le nombre de niveaux suffisent). Les familles essayées, dans l'ordre :

| Famille | Ce qui change |
|---|---|
| **Maison compacte** | un seul volume rectangulaire (bande jour, couloir, bande nuit) |
| **Maison en L** | une aile prolonge la façade de jour ; sur une parcelle trop étroite, le L est essayé avec un étage |
| **Maison à patio** | plan en U : deux ailes autour d'une cour intérieure (patio dallé et planté, au métré) |
| **Maison à étage (R+1)** | si la demande est de plain-pied : chambres à l'étage, moins d'emprise, plus de jardin |
| **Maison de plain-pied** | si la demande est à étage (sauf boutique avec logement à l'étage) |

Chaque variante passe la **vérification complète** ; seules celles **sans erreur et dans la tolérance de surface**
sont proposées, les formes écartées sont listées avec leur raison (« Formes essayées mais écartées »). Deux
variantes de même forme (mêmes niveaux, même emprise, mêmes dimensions) ne sont jamais proposées ensemble. Sans parcelle
saisie, si seul le terrain *supposé* dans le programme (par exemple 15 × 20 m ajouté par l'IA) empêche une forme de
plain-pied, la variante est dessinée sans cette limite et l'avertissement le dit (saisissez la parcelle pour
vérifier).

L'écran **Comparer les variantes** (bouton du bandeau de vérification, ou onglet Variantes, puis **Proposer des
variantes**) montre côte à côte, pour chaque variante : le plan 2D de chaque niveau, une perspective 3D, la
description, **1 ou 2 points forts et points faibles** calculés en code à partir des chiffres (la moins chère, le
meilleur confort climatique, le plus grand jardin, trop de couloirs, un escalier à monter…), puis un **tableau de
comparaison** : surface habitable (et écart à la demande), niveaux, emprise au sol, part des circulations, nombre de
pièces, **coût estimé en FCFA** (devis rapide : le même métré et le même bordereau que le devis du dossier, imprévus
compris, avec la source et la date des prix), coût au m², score de confort climatique (V1.9), ventilation
traversante, et sur une parcelle les places de stationnement et le jardin restant.

Sur chaque carte : **☆ favori**, **Choisir cette variante** (elle devient le projet en cours ; les autres restent
dans l'onglet Variantes, enregistrées avec le projet, pour y revenir), **Régénérer** (une autre disposition de la
même famille, ou une famille pas encore proposée, toujours sans IA) et **Supprimer**. Le bouton **Planche PDF
« Comparaison des variantes »** produit une planche A3 (cadre et cartouche du dossier, plans à la même échelle,
perspectives, points forts et faibles, tableau, mention des prix) pour présenter les options à un client. Le
**journal de suivi** note la génération, le favori, le choix de la variante, l'export, avec la date et l'heure.
Captures : `docs/essais/v1.10-*.png`.

### Partir d'un plan existant (nouveau en 1.11)

Le bouton **Importer un plan** (en haut, à côté d'Exporter) transforme un plan que vous possédez déjà en projet
Ossature normal : vérification complète, cotations, 3D, niveaux, dossier, parcelle. Trois étapes : **Fichier**,
puis **Calques et unité** (DXF) ou **Échelle** (image, PDF), puis **Vérification**.

**Fichier DXF** (AutoCAD ou tout autre logiciel de dessin, jusqu'à 20 Mo) :
- **écran de correspondance des calques** : pour chaque calque (nombre de lignes, arcs, blocs, textes, cotes), son
  rôle — murs, portes, fenêtres, cotes, mobilier, noms de pièces ou *ignoré*. Les rôles sont devinés par le nom
  (A-MURS, WALLS, PORTES, DOORS, COTATION…) et, pour des calques mal nommés (« 0 », « Calque2 »…), par leur contenu :
  paires de lignes parallèles → murs, arcs d'un quart de tour → portes, lignes doublées courtes → fenêtres, blocs →
  mobilier, textes, cotes. Les hachures et calques inutiles sont ignorés ;
- **unité** : lue dans l'en-tête du fichier ($INSUNITS) ou déduite des dimensions (mm, cm, m), modifiable ; elle se
  **vérifie avec une cote connue** : une cote du fichier (ou une mesure) et la longueur réelle, l'écart s'affiche
  (« Échelle juste » sous 2 %), avec un bouton pour corriger l'unité ;
- **détection** : les **murs** à partir des paires de lignes parallèles (épaisseur mesurée, raccordés aux angles et
  aux T), les **portes** à partir des arcs et des blocs, les **fenêtres** à partir des blocs, des traits de châssis
  et des **ruptures dans les murs** ; les noms de pièces à partir des textes (surfaces et numéros retirés), les meubles
  à partir des blocs (par leur nom, sinon par leurs dimensions).

**Image ou PDF** (PNG, JPG, PDF — première page ou page choisie —, 20 Mo au plus ; l'image est réduite à 2 400 px pour
l'analyse) :
- **Redresser** une photo prise de travers : placer les 4 coins d'un rectangle connu (le contour de la maison) et ses
  dimensions réelles ;
- **Caler l'échelle** : cliquer deux points d'une cote connue et saisir la distance réelle ;
- **Lecture automatique (sans envoi)** : analyse dans votre navigateur (murs pleins ou en double trait, arcs de
  portes, traits de fenêtres), avec **indicateur de progression** par étape ; moins d'une seconde sur un ordinateur
  modeste ;
- **Lecture assistée par l'IA** : l'image (réduite à 1 280 px) est envoyée à un modèle capable de lire les images,
  dans les offres gratuites (Gemini Flash-Lite, puis Gemini Flash, Llama 4 Scout chez Groq, Gemma chez OpenRouter),
  **uniquement depuis le serveur** ; il propose murs, portes, fenêtres et noms de pièces. **Avant tout envoi, un
  message demande votre accord**, en rappelant que l'image passe par un service externe gratuit et ne doit contenir
  aucune information personnelle (noms, adresses). Sans accord, seul le décalque à la main est proposé ; si l'IA est
  indisponible, un message le dit et le décalque reste possible ;
- **Décalquer à la main** : l'image devient le calque de fond du plan, à l'échelle, et vous redessinez avec les
  outils habituels (mur, porte, fenêtre).

**Vérification avant création** : le résultat proposé est affiché **en surbrillance par-dessus le plan d'origine**
(murs en rouge, portes en vert, fenêtres en bleu, éléments douteux en orange). Cliquez un élément pour le corriger
(épaisseur et façade d'un mur, extrémités à glisser, type d'ouverture, nom de pièce) ou l'**écarter** ; « Ce mur mesure
en vrai… » remet toute l'échelle d'après une longueur connue. **Créer le projet** fabrique murs (type de mur le plus
proche), portes et fenêtres (type du catalogue le plus proche), pièces fermées et nommées, meubles et dalle, puis
passe les corrections automatiques et la vérification.

**Après l'import** : la fiche de suivi et le journal gardent la référence du fichier (« Projet créé à partir du plan
« maison.dxf » importé le 31/12/2026 … ») ; l'image ou le dessin DXF d'origine reste en **calque de fond**, avec un
petit panneau en bas à droite du plan : **Plan d'origine** (afficher / masquer), **opacité** réglable, **Retirer**.
Le calque de fond n'est jamais envoyé aux IA (conception, génie civil, notice).

Fichiers d'essai : `tests/donnees/import/` (deux DXF, scan, photo de travers, croquis, PDF de 2 pages).
Captures : `docs/essais/v1.11/`.

### Étages, escaliers, toitures et éclairage (nouveau en V2)

**Les niveaux.** Le panneau **Niveau** en haut du plan 2D (toujours visible) permet de changer d'étage,
d'**ajouter un niveau au-dessus** ou **en dessous** et de **dupliquer** le niveau courant (murs, ouvertures,
pièces, mobilier). La case **Niveau inférieur** affiche l'étage du dessous en transparence pour aligner les murs
et les poteaux. L'onglet **Niveaux** du panneau de droite (icône des calques) liste les niveaux avec leur
altitude (référence **±0,00 = sol fini du RDC**), leur hauteur d'étage (2,80 m par défaut), leur dalle (16 cm)
et la hauteur sous plafond calculée ; on y règle aussi le **terrain** (altitude du terrain naturel, terrain en
pente avec les altitudes aux 4 angles) et les **règles** (valeurs par défaut modifiables).

**Les escaliers.** Onglet **Escaliers** de la Bibliothèque : droit, quart tournant, deux quarts tournants,
demi-tournant, en L avec palier, balancé, hélicoïdal, à limon central, à marches suspendues, extérieur
maçonné, de secours métallique. On le glisse sur le plan : le nombre de marches, la hauteur de marche
(16 à 18 cm), le giron (25 à 30 cm), la formule de Blondel (60 à 64 cm), l'échappée (≥ 2,00 m) et la largeur
(≥ 0,90 m) sont calculés selon la hauteur entre les niveaux et affichés dans les propriétés, avec un
avertissement si une valeur sort de la plage. La **trémie** est découpée dans la dalle du dessus et bordée
d'un **garde-corps de trémie** ; main courante d'un côté ou des deux.

**Les garde-corps.** Onglet **Garde-corps** : barreaudage métal, fer forgé, verre feuilleté (avec ou sans
main courante), câbles inox, bois, mur bahut, acrotère béton, claustra, tôle perforée, mixte, main courante
murale… Hauteur ≥ 1,00 m, barreaux espacés de 11 cm au plus, avertissement pour les lisses horizontales
(escaladables). La vérification cherche les **chutes de plus de 1 m** (balcon, terrasse accessible, trémie,
escalier ouvert, rampe) et signale chaque oubli ; l'IA les pose automatiquement dans ses conceptions.

**Les toitures.** Dans les propriétés du projet (ou de chaque **partie** du bâtiment) : monopente,
2 versants, 4 versants, demi-croupe, pyramidale, mansarde, papillon, sheds, toit plat ou **toiture-terrasse**
(accessible avec garde-corps ou acrotère ≥ 1,00 m, ou non accessible). Couvertures : bac acier, tôle ondulée,
bac alu, tuiles terre cuite ou béton, bardeaux, dalle étanchée, toiture végétalisée. Pente en % ou en degrés
(avec la pente minimale conseillée de chaque couverture), débord de 60 cm par défaut, acrotère, gouttières et
descentes, charpente bois ou métal schématisée, faux plafond. Sur un plan en L, les **noues et arêtiers** sont
calculés, et une partie basse adossée à un étage reçoit automatiquement un appentis.

**L'éclairage.** Onglet **Éclairage** : plafonnier, suspension, spot encastré, applique, réglette et ruban LED,
lampadaire, lampe de chevet, sous-meuble de cuisine, éclairage de marches ; et en extérieur applique, hublot,
projecteur, borne, spot de sol, lampadaire solaire, éclairage de portail, guirlande. Puissance, couleur
(chaud, neutre, froid), flux et hauteur de pose sont réglables. Les luminaires apparaissent dans le **plan
électrique** de chaque niveau du dossier. En 3D, le bouton **Nuit** allume les lumières : quelques lumières
réelles (les plus puissantes, selon la qualité) et des **halos simulés** pour les autres, pour rester fluide
sur un Core i3.

**Les pentes.** Rampes PMR (5 % maximum par défaut, paliers de repos tous les 10 m) et de garage, avec
avertissement si la pente est trop forte ; terrain en pente en 3D avec talus et murs de soutènement simples ;
déblais et remblais estimés dans le métré ; flèches de pente (en %) sur les terrasses, les cours et le plan de
toiture.

**En 3D**, la barre en haut à gauche propose **Tous**, **Éclater** (les niveaux s'écartent, animation) et
**Isoler un niveau**.

### Exporter

Bouton **Exporter** :
- **Maquette IFC** (.ifc) : le format standard du BIM, lisible par les logiciels professionnels.
  Elle contient les **types** (IfcWallType, IfcDoorType, IfcWindowType, types de meubles), les **matériaux**
  (avec masse volumique et conductivité thermique), la **composition des murs en couches**
  (IfcMaterialLayerSet), les **revêtements** de sols et de murs (IfcCovering) et le **mobilier**
  (IfcFurniture, IfcSanitaryTerminal, IfcElectricAppliance, IfcLightFixture, IfcTank) ;
- **Plan 2D** en image **PNG**, en **SVG** (vectoriel) ou en **PDF** prêt à imprimer (A4) ; la case
  « Inclure les cotes, l'échelle et le nord » ajoute ou retire les cotes automatiques, l'échelle et la flèche du nord ;
- **Sauvegarde du projet** (.json) et **Ouvrir une sauvegarde** : pour garder une copie ou changer d'ordinateur.

### Sauvegarde automatique

Le projet est enregistré **automatiquement dans votre navigateur** (en bas : « ✓ Enregistré »), 0,4 s après
chaque geste, et tout de suite si la page est rechargée ou fermée avant.
Il est retrouvé quand vous revenez sur le site, **sur le même ordinateur et le même navigateur**.
Pour plus de sécurité, exportez de temps en temps la sauvegarde .json.

---

## 2. Le moteur IA : plusieurs IA gratuites en relais

### Les clés (déjà rangées dans Vercel)

Les clés ne sont **jamais** écrites dans le code. Elles sont dans Vercel → projet **logiciel-archicad** →
**Settings** → **Environment Variables** (environnement *Production*) :

| Variable | Fournisseur | Où créer une clé |
|---|---|---|
| `NVIDIA_API_KEY` | NVIDIA (build.nvidia.com) | <https://build.nvidia.com> |
| `GROQ_API_KEY` | Groq | <https://console.groq.com> |
| `ZAI_API_KEY` | Z.ai (GLM) | <https://z.ai> |
| `OPENROUTER_API_KEY` | OpenRouter (modèles « :free ») | <https://openrouter.ai> |
| `GEMINI_API_KEY` | Google Gemini | <https://aistudio.google.com> |

Un fournisseur **sans clé est simplement ignoré**. Après un changement de clé, il faut **redéployer**
(onglet *Deployments* → ⋯ → *Redeploy*). Le navigateur n'appelle **jamais** une IA directement : tout passe
par les routes serveur `/api/ia`, `/api/discussion` et `/api/meuble`.

### L'ordre du relais

Ordre fixé le **21 décembre 2026** d'après les essais en ligne (les plus rapides et fiables d'abord) :

| Tâche | Ordre des IA essayées |
|---|---|
| **Conception** (programme du plan) | Groq gpt-oss-120b → Groq Qwen → Gemini Flash → Gemini Flash-Lite → OpenRouter (gratuit) → NVIDIA Nemotron 3 Ultra → Z.ai GLM-4.7-Flash |
| **Retouches** (« Demander à l'IA ») | Groq Qwen → Gemini Flash-Lite → Groq gpt-oss-120b → Gemini Flash → OpenRouter → Z.ai |
| **Discussion génie civil** | Groq Qwen → Gemini Flash-Lite → Groq gpt-oss-120b → OpenRouter → Z.ai |
| **Meuble sur mesure** | Groq Qwen → Gemini Flash-Lite → OpenRouter → Z.ai |
| **Notice du dossier** | Gemini Flash-Lite → Groq Qwen → OpenRouter → Z.ai |

Changements du 21 décembre 2026 : **NVIDIA Qwen retiré du relais** pour toutes les tâches ; **NVIDIA Nemotron 3
Ultra** gardé uniquement pour la conception, en avant-dernière position (avant Z.ai).

Changements du 19 décembre 2026 :
- **NVIDIA DeepSeek V4 remplacé par NVIDIA Nemotron 3 Ultra** (`nvidia/nemotron-3-ultra-550b-a55b`, secours
  `nvidia/nemotron-3.5-lightning-30b-a3b`) : `deepseek-v4-pro` et `deepseek-v4.1-flash` renvoient « 410 fin de vie »
  et aucun DeepSeek ne figure plus au catalogue NVIDIA.
- **NVIDIA Kimi** (`moonshotai/kimi-k3.1-pro`) et **NVIDIA GLM-5** (`z-ai/glm-5.3-flash`) : retirés du relais (aucun
  morceau de réponse en 8 s, ni même en 40 s). Ils restent décrits dans `config.ts` et testables.
- **Z.ai GLM-4.7-Flash** passe en **dernier** : réflexion déjà désactivée, mais le serveur gratuit répondait
  « surchargé » / « Rate limit reached » ou rien du tout à chaque essai. `glm-5.3-flash` chez Z.ai est payant.
- **Gemini** : `gemini-flash-latest` / `gemini-flash-lite-latest`, secours `gemini-3.5-flash` / `gemini-3.5-flash-lite`
  (les 2.5 renvoient 404 pour les nouveaux comptes). Flash restait muet aux heures de pointe ; Flash-Lite répond en < 1 s.
- **Groq Qwen** : limite réelle de **7 000 tokens d'entrée par minute** (erreur 413) ; le relais le saute quand la
  demande est plus grosse.
- **Retouches en « changements »** : l'IA ne réécrit plus tout le plan, elle renvoie seulement ce qu'il faut
  ajouter, modifier ou supprimer (réponse 5 à 10 fois plus courte). Elle reçoit une liste de **repères** par pièce
  (murs extérieurs et orientation, portions de mur, zones déjà occupées et libres), et le correcteur automatique
  ne déplace plus une fenêtre dans une autre pièce.

Les réponses arrivent **en streaming** (morceau par morceau). On passe à l'IA suivante :
- si **aucun morceau de réponse n'arrive en 8 s** (variable `IA_PREMIER_MORCEAU_MS`) ;
- si la réponse complète dépasse **20 s** pour les retouches, la discussion et les meubles, **45 s** pour la conception ;
- en cas d'erreur **429** (trop de demandes), **402** (crédit épuisé), **503** (surcharge) ou de **réponse invalide**
  (JSON illisible ou refusé par la vérification Zod).

Mise de côté :
- **429 / 402 / clé refusée** : tout de suite, **10 minutes** (ou le temps d'attente annoncé), et **jusqu'au
  renouvellement du quota** si c'est le quota du jour ;
- **délai, surcharge, réponse invalide** : seulement après **2 échecs d'affilée**, pendant 10 minutes. Le compteur
  repart à zéro à la première réponse correcte.

Si un identifiant de modèle n'existe pas (ou plus), l'identifiant suivant de la liste est essayé automatiquement
(y compris pour un modèle « en fin de vie », erreur 410).
La **réflexion** (« thinking ») est désactivée pour Z.ai GLM-4.7-Flash (`thinking: {type: "disabled"}`) et Kimi :
elle ralentit beaucoup la réponse sans améliorer un JSON court. Si un fournisseur refuse le mode JSON, le client
réessaie sans mode JSON en **gardant** la réflexion désactivée.
Un quota ou un crédit épuisé chez NVIDIA ou OpenRouter met tout le fournisseur de côté (leurs quotas sont
partagés entre modèles) ; une lenteur ou une surcharge ne met de côté que le modèle concerné.

**Identifiants vérifiés le 19 décembre 2026** (catalogues et bouton « Tester », en ligne) : Groq `openai/gpt-oss-120b`
et `qwen/qwen3.8-27b` ; Gemini `gemini-flash-latest`, `gemini-flash-lite-latest` ; NVIDIA
`nvidia/nemotron-3-ultra-550b-a55b`, `qwen/qwen4-35b-a3b` ; OpenRouter `nvidia/nemotron-3-ultra-550b-a55b:free`
(`z-ai/glm-5.3:free` était saturé chez son hébergeur) ; Z.ai `glm-4.7-flash`. Résultats détaillés dans
`docs/essais/LISEZMOI.md`.

### Les limites des offres gratuites (décembre 2026, à revérifier chez chaque fournisseur)

| Fournisseur | Limites | Remarque |
|---|---|---|
| **NVIDIA** | 40 requêtes par minute | **Offre réservée aux tests et au développement** : à remplacer par une offre payante ou un autre fournisseur **avant un lancement public**. |
| **Groq** | ≈ 8 000 tokens par minute et 200 000 par jour, **pour chaque modèle** | Le plus rapide aux essais (0,1 à 0,3 s). Qwen : 7 000 tokens d'entrée par minute seulement ; une retouche d'un grand projet le dépasse, Groq Qwen est alors sauté. |
| **Z.ai** | GLM-4.7-Flash gratuit, **une seule requête à la fois** | Une file d'attente (15 s au plus) évite les refus ; au-delà, l'IA suivante prend le relais. |
| **OpenRouter** | **50 requêtes par jour** au total, 20 par minute, modèles « :free » uniquement | Dernier recours. |
| **Gemini** | Flash ≈ 5 requêtes par minute et **20 par jour** ; Flash-Lite ≈ 15 par minute et **500 par jour** (chiffres publiés fin 2026, Google ne fixe pas de valeur officielle) | Le **quota réel** du compte est lu dans la réponse 429 de Gemini (« quotaValue ») et remplace automatiquement la valeur de `config.ts` (gardé 30 jours, visible sur « État des IA »). Quota renouvelé vers 9 h (heure de Paris). |

### Économies

- Prompts courts : en conception, l'IA ne renvoie que le programme (quelques centaines de tokens) ;
  en retouche, le plan est envoyé **allégé** (sans discussion, cotes, textes, étude de sol ni luminaires) et l'IA ne renvoie que les changements.
- Génie civil : seulement les **6 derniers messages** et un **résumé du projet**.
- **Cache serveur** (24 h) : une demande identique ne rappelle pas l'IA.
- **Limite douce par utilisateur** (adresse IP, anonymisée) : 40 conceptions, 60 retouches, 80 questions et
  30 meubles par jour. Changez ces nombres dans `REGLAGES.limiteParJour` (`lib/ia/config.ts`).
- **Protection des routes IA** (`lib/securite.ts`) : chaque appel doit venir des pages d'Ossature (en-têtes
  `Sec-Fetch-Site` / `Origin`, sinon refus 403) et une même adresse IP est limitée à **12 appels par minute**
  (`REGLAGES.limiteParMinute`, compteur Upstash ; au-delà : 429 avec un message en français). Corps de plus de
  3 Mo refusés (413). Les messages d'erreur de validation sont en français. Le site envoie aussi des en-têtes de
  sécurité (`next.config.ts` : pas d'affichage dans un cadre, pas de détection de type, politique de référent…).
- **NVIDIA** : si un modèle est « dégradé » chez NVIDIA (erreur « DEGRADED function »), son identifiant de
  secours est essayé aussitôt, avant de passer au fournisseur suivant.
- **Budget du jour** : pour les retouches, la discussion, les meubles et les notices, un modèle qui a consommé
  **plus de 80 %** de son quota du jour (requêtes ou tokens, d'après les compteurs Upstash) passe **en fin de
  liste** ; la conception garde son ordre (Groq gpt-oss-120b reste disponible pour elle). Réglages :
  `REGLAGES.seuilBudget` et `REGLAGES.tachesEconomes`.
- **Z.ai**, saturé la plupart du temps : au premier échec il est **laissé de côté une heure**, puis retenté une
  seule fois (`pauseApresEchecMs` dans `config.ts`).
- Quand tout est épuisé : message clair avec l'**heure de retour** ; « Je dessine », « L'IA conçoit » (sans IA)
  et « Autre variante » continuent de fonctionner.

### Suivi : la page « État des IA »

Lien **« IA : prête »** en bas à droite de l'atelier, ou bouton **État des IA** dans *Personnaliser mon espace*
(adresse `/etat-ia`). Elle montre les fournisseurs actifs, épuisés (et jusqu'à quand) ou sans clé, la dernière IA
qui a répondu, les requêtes et tokens du jour et les erreurs récentes. Elle donne aussi la **capacité restante
aujourd'hui** (nombre approximatif de conceptions et de messages encore possibles, d'après les quotas connus et
les compteurs ; NVIDIA et Z.ai, sans limite du jour connue, sont cités à part) et le **journal des 30 derniers
jours** : requêtes réellement envoyées par fournisseur et par type de tâche (clés Upstash `oss:jr:<jour>:<fournisseur>:<tâche>`,
gardées 31 jours ; « cache » = réponses servies sans appel). Sous chaque réponse de l'IA, l'atelier
indique discrètement laquelle l'a produite.

Les compteurs sont gardés **en mémoire du serveur** (remis à zéro à chaque redémarrage). Pour des compteurs
durables et partagés, ajoutez l'intégration gratuite **Upstash Redis** dans Vercel (onglet *Storage*) : les
variables `KV_REST_API_URL` / `KV_REST_API_TOKEN` (ou `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`)
sont alors utilisées automatiquement, sans changer le code.

Pour le diagnostic : `/api/etat-ia?catalogues=1` liste les modèles annoncés par chaque fournisseur (et dit si les
identifiants de `config.ts` y figurent) ; `/api/etat-ia?essai=1` envoie un tout petit message à chaque modèle ; `?essai=nvidia&id=<identifiant>` teste un
seul identifiant (même absent de `config.ts`), `&premier=30000` allonge l'attente du premier morceau.

**Bouton « Tester »** (une colonne du tableau des fournisseurs) : envoie une petite requête à chaque modèle du
fournisseur, hors relais (sans cache ni mise de côté), et affiche : réponse OK ou erreur précise, temps du
**premier morceau**, **temps total**, identifiant du **modèle utilisé**, réglage accepté et « réflexion reçue » le
cas échéant. Même chose en ligne de commande : `/api/etat-ia?essai=zai` (ou `nvidia`, `groq`, `openrouter`, `gemini`).

### Contrôle de santé en arrière-plan (nouveau le 21 décembre 2026)

But : **ne plus jamais faire attendre l'utilisateur** à cause d'une IA en panne. Chaque modèle du relais a un état
de santé gardé dans Upstash (clé `oss:sante:<modèle>`, 3 jours) : **disponible**, **saturé** (limite ou quota
atteint), **trop lent** (aucun morceau de réponse en 8 s) ou **en panne**, avec l'heure et la source.

- **Au fil de l'eau** : le résultat de chaque vraie requête met à jour l'état du modèle qui l'a traitée.
- **Le relais saute sans attendre** tout modèle « en panne » ou « trop lent » : il n'est plus essayé qu'en tout
  dernier recours, si tous les autres ont échoué (le service n'est donc jamais refusé à cause d'une marque).
- **Retest en arrière-plan** : un modèle sauté est retesté par une requête séparée, lancée **après** la réponse à
  l'utilisateur (`after()` de Next.js), au plus **une fois toutes les 10 minutes** (un verrou Upstash empêche les
  doublons). Pour les quotas très serrés, l'intervalle s'allonge : au plus 25 % du quota du jour pour les retests
  (Gemini Flash : toutes les 4 h 48).
- **Contrôle planifié** : `/api/sante` teste tous les modèles du relais qui sont « dus ». Il est appelé **toutes
  les 5 minutes** par le flux GitHub `.github/workflows/sante-ia.yml` (gratuit, le dépôt étant public ; GitHub
  peut décaler les exécutions de quelques minutes) et **une fois par jour** par le cron Vercel (`vercel.json`,
  seule fréquence permise par l'offre Hobby). Un modèle en bonne santé n'est recontrôlé que si cela reste sous
  **5 % de son quota du jour** : NVIDIA toutes les 5 min, Groq toutes les 29 min, Gemini Flash-Lite toutes les
  58 min, Gemini Flash une fois par jour (OpenRouter : son quota de 50/jour est partagé).
- **Très peu de quota** : prompt minuscule (« Dis ok »), réponse limitée à **16 tokens**. Ces contrôles sont
  **comptés à part** (colonne « Contrôles de santé » du journal, clés `oss:jrs:<jour>:<fournisseur>`).
- **Protection facultative** : si la variable `CRON_SECRET` est définie dans Vercel, `/api/sante` exige
  `Authorization: Bearer <secret>` et répond 401 sinon (Vercel l'envoie seul pour son cron ; pour GitHub, créez
  un secret de dépôt du même nom et de même valeur). **Après avoir ajouté ou changé la variable dans Vercel,
  redéployez** : elle n'est prise en compte qu'au déploiement suivant. Si les deux valeurs diffèrent, la
  tâche GitHub « Santé des IA » échoue (en rouge dans l'onglet *Actions*).
- La page **État des IA** affiche la santé de chaque modèle (pastille), l'heure du dernier contrôle, sa source
  (contrôle ou vraie requête) et le temps de réponse.

Réglages dans `lib/ia/sante.ts` (`SANTE` : `retestMs`, `intervalleMs`, `partQuota`, `partQuotaPanne`, `tokensMax`).
Les tests (`tests/relais.ts`, section « Santé des IA ») vérifient avec de faux serveurs qu'un fournisseur en
panne ou trop lent **n'ajoute plus aucune seconde** à une vraie requête. Pour mesurer en ligne le temps de
réponse moyen : `node tests/mesure-temps.mjs resultat.json 4` (4 conceptions, 4 retouches, 4 discussions).

### Changer un modèle

**Tout est dans un seul fichier : `lib/ia/config.ts`.**
- `MODELES` : pour chaque modèle, `ids` est la liste des identifiants à essayer **dans l'ordre** (le premier qui
  existe sert), avec ses limites (`requetesParJour`, `tokensParMinute`…) et ses réglages (`extra`).
- `ROUTES` : l'ordre du relais pour chaque tâche.
- `REGLAGES` : délais par tâche (`delaiParTacheMs` : 20 s ou 45 s), délai du premier morceau (8 s),
  nombre d'échecs avant mise de côté (2), durée d'exclusion, cache,
  limites par utilisateur, nombre de tokens par réponse.
- Pour Gemini, la variable Vercel **GEMINI_MODEL** remplace le modèle Flash sans toucher au code.
- L'ancienne méthode (l'IA dessine tout le plan) reste disponible en secours : variable Vercel
  **IA_METHODE_CONCEPTION=directe** (désactivée par défaut).

### Ajouter un fournisseur

1. S'il est **compatible OpenAI** (adresse `…/chat/completions`, clé en `Authorization: Bearer`), ajoutez-le dans
   `FOURNISSEURS` (`id`, `nom`, `format: "openai"`, `base`, `cle`: le nom de la variable d'environnement,
   heure de renouvellement du quota en UTC).
2. Ajoutez son ou ses modèles dans `MODELES` (avec `fournisseur: "<id>"`), puis leur clé dans `ROUTES`.
3. Ajoutez la clé dans Vercel (Settings → Environment Variables) et redéployez.
4. Un format différent demande une fonction d'appel dans `lib/ia/clients.ts` (comme `appelerGemini`).

---

## 3. À quoi sert chaque fichier

| Fichier / dossier | Rôle |
|---|---|
| `app/page.tsx`, `app/layout.tsx` | La page web (elle affiche l'éditeur ; le cadre applique le thème avant l'affichage). |
| `app/personnaliser/page.tsx` | La page « Personnaliser mon espace ». |
| `app/globals.css` | L'apparence : tout passe par des **variables CSS** (`--fond`, `--accent`, `--rayon`…). |
| `catalogue/*.json` | **Le catalogue** (données, sans code) : `murs.json`, `portes.json`, `fenetres.json`, `materiaux.json`, `sols.json`, `revetements-muraux.json`, `mobilier.json`, `decoration.json`, et `formes.json` (la forme 3D des meubles). `mobilier-monde.json` et `formes-monde.json` sont produits par `outils/generer_catalogue_monde.py`. |
| `lib/import/*.ts` | **V1.11** : import d'un plan existant — lecture DXF (`dxf.ts`), rôles des calques, unité, cotes, portes, fenêtres et meubles (`analyse-dxf.ts`), murs par paires de traits et ruptures (`murs.ts`), pièces fermées (`pieces.ts`), analyse d'image, calage, redressement (`image.ts`), réponse de l'IA (`lecture-ia.ts`), fichiers et PDF côté navigateur (`fichier.ts`), création du projet (`projet.ts`). |
| `components/ImporterPlan.tsx`, `app/api/lecture-plan/route.ts`, `lib/ia/lecture-plan.ts` | **V1.11** : l'assistant « Partir d'un plan existant » ; la route serveur de lecture d'image par l'IA (accord obligatoire). |
| `lib/variantes/*.ts` | **V1.10** : familles de variantes (compacte, L, patio, étage, plain-pied), vérification et rejet, indicateurs (devis rapide, confort, jardin…), points forts et faibles, régénération, planche PDF « Comparaison des variantes », vignettes 3D. |
| `components/OngletVariantes.tsx` | **V1.10** : l'écran « Comparer les variantes » (cartes, tableau, favori, choix, export). |
| `lib/parcelle/*.ts` | **V1.8** : géométrie de la parcelle (bornes, limites, zone constructible), import DXF, implantation automatique et variantes, aménagements extérieurs, contrôles d'implantation, dessin 2D et 3D. |
| `components/PanneauParcelle.tsx` | Le panneau « Ma parcelle ». |
| `lib/dossier/planches-parcelle.ts` | Situation, masse et implantation sur la vraie parcelle (piquetage depuis les bornes). |
| `catalogue/exterieurs.json` | Clôtures, portail, portillon, allée, stationnement, cour, terrasse, jardin, fosse, puisard. |
| `lib/catalogue/index.ts` | Lit et vérifie le catalogue ; recherche, couleurs, couches des murs, formes des meubles. |
| `lib/espace/themes.ts` | Les 5 thèmes, le calcul des couleurs et des contrastes, l'import/export. |
| `lib/espace/useEspace.ts` | Les préférences d'affichage partagées par l'éditeur et la page Personnaliser. |
| `components/Bibliotheque.tsx` | Le panneau Bibliothèque (onglets, recherche, vignettes dessinées en SVG). |
| `components/Personnaliser.tsx` | Le contenu de la page Personnaliser (réglages + aperçu). |
| `app/api/ia/route.ts` | La route serveur du moteur IA (`/api/ia`). |
| `components/Editeur.tsx` | L'application : modes, onglets, annuler/rétablir, sauvegarde, exports. |
| `components/Plan2D.tsx` | L'éditeur de plan 2D : outils, aimantation, souris. |
| `components/Vue3D.tsx` | La vue 3D : boutons (vues, visite, outils, soleil, qualité, légende). |
| `lib/vues/moteur3d.ts` | Le moteur 3D (three.js) : rendu à la demande, qualité, soleil et ombres, caméra, visite, coupe, mesure. |
| `lib/vues/scene3d.ts` | La construction de la scène 3D : géométries fusionnées, meubles instanciés, arêtes, couleurs par catégorie. |
| `lib/vues/mesures.ts` | Règles graduées, repère, cotations automatiques (calcul et dessin SVG). |
| `lib/vues/soleil.ts` | Position du soleil (heure, jour, latitude). |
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
| `lib/export/pdf.ts` | Un petit générateur de PDF (texte simple, ou une image : le plan à imprimer). |
| `lib/modele/schema.ts` | **Le modèle de bâtiment** (format JSON + vérifications Zod). |
| `lib/modele/geometrie.ts` | Calculs : longueurs, surfaces, intersections… |
| `lib/modele/operations.ts` | Ajouter, modifier, déplacer, supprimer des éléments. |
| `lib/ia/config.ts` | **Tous les fournisseurs, modèles, limites et l'ordre du relais** (le fichier à modifier). |
| `lib/ia/clients.ts` | Les appels HTTP : client commun au format OpenAI, client Gemini. |
| `lib/ia/relais.ts` | Le relais : cache, limites, essai des IA dans l'ordre, exclusions. |
| `lib/ia/suivi.ts`, `lib/ia/stockage.ts` | Compteurs du jour, exclusions, cache (mémoire ou Upstash Redis). |
| `lib/ia/sante.ts`, `app/api/sante/route.ts`, `.github/workflows/sante-ia.yml` | Santé des IA : état de chaque modèle, saut sans attente, retests et contrôle planifié. |
| `lib/ia/erreurs.ts` | Les codes d'erreur de l'IA. |
| `lib/ia/moteur.ts` | Le moteur : programme (conception), retouches, messages d'erreur en français. |
| `lib/generateur/programme.ts` | Le **programme** d'un plan (format vérifié par Zod) et sa lecture sans IA. |
| `lib/generateur/generer.ts` | Le **générateur de plans** (bandes, couloir, murs, portes, fenêtres, variantes). |
| `lib/generateur/meubler.ts` | Le **mobilier par règles**. |
| `app/api/etat-ia/route.ts`, `components/EtatIA.tsx`, `app/etat-ia/page.tsx` | La page « État des IA ». |
| `lib/vues/plan-svg.ts` | Dessin du plan 2D (écran et export). |
| `lib/vues/elevations.ts` | Calcul des façades et de la coupe. |
| `lib/export/ifc.ts` | Export IFC4 (écrit directement, fonctionne partout) ; « enrichi » avec la toiture, la structure et les réseaux du dossier. |
| `components/OngletDossier.tsx` | L'onglet **Dossier** (pièces, réglages, liste des planches, aperçu, vérification, prix, notice, exports). |
| `lib/dossier/` | **Le dossier de plans**, calculé en code : `index.ts` (génération par étapes), `analyse.ts` (pièces, murs porteurs, menuiseries), `toiture.ts`, `structure.ts` (prédimensionnement), `reseaux.ts` (électricité, plomberie, assainissement), `metre.ts` (surfaces, métré, devis), `planche.ts` (formats, échelles, cartouche), `dessin.ts` (traits, hachures, cotes, tableaux), `plan.ts`, `elevation.ts` (façades et coupes, lignes cachées), `planches-*.ts` (une fonction par planche), `verification.ts`, `notice.ts`, `perspectives.ts` (captures 3D), `svg.ts`, `export-pdf.ts`, `export-dxf.ts`, `export-tableaux.ts`. |
| `catalogue/prix.json` | **Les prix unitaires du devis** (FCFA, à mettre à jour). |
| `lib/ia/notice.ts`, `app/api/notice/route.ts` | La notice descriptive rédigée par l'IA (côté serveur, à la demande). |
| `catalogue/escaliers.json`, `garde-corps.json`, `toitures.json`, `eclairage.json` | **Les catalogues V2** (données seules, faciles à enrichir comme le mobilier). |
| `catalogue/regles-construction.json`, `lib/regles.ts` | **Les règles de construction** (hauteur d'étage, marches, Blondel, échappée, garde-corps, pentes, rampes…), valeurs par défaut modifiables. |
| `lib/niveaux/` | Niveaux : altitudes, ajout, duplication, vue d'un niveau. |
| `lib/escaliers/` | Calcul des escaliers (marches, Blondel, échappée), géométrie des 11 types, trémies. |
| `lib/garde-corps/` | Garde-corps : exigences (chutes > 1 m), oublis, pose automatique, contrôles. |
| `lib/toitures/` | Toitures par parties : découpage du plan, versants, noues, arêtiers, pignons, gouttières. |
| `lib/eclairage/` | Luminaires : placement automatique, lumière émise. |
| `lib/pentes/` | Terrain en pente, terrassement, rampes, flèches de pente. |
| `lib/generateur/etages.ts` | Le **générateur multi-niveaux** (empilement, escaliers, balcons, terrasses, toiture, éclairage, terrain). |
| `lib/verification/niveaux.ts` | Vérification multi-niveaux (escaliers, garde-corps, structure, pièces d'eau, pentes, éclairage). |
| `lib/vues/plan-v2.ts`, `lib/vues/scene3d-v2.ts` | Dessin 2D et 3D des escaliers, garde-corps, luminaires, rampes, toitures et terrain. |
| `components/PanneauNiveaux.tsx`, `components/ProprietesV2.tsx` | Le sélecteur et l'onglet Niveaux ; les propriétés des escaliers, garde-corps, luminaires, rampes et toitures. |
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

### Tests

```bash
npm test
```
→ Tests unitaires (modèle, catalogue, vues, IFC, **générateur** : studio de 30 m², T3 de 70 m², maison de
4 chambres de 150 m², chaque variante sans erreur ; **dossier complet** des 3 programmes types : chaque planche
existe, aucune erreur de vérification, cotes justes à l'échelle, métré cohérent avec le modèle, exports bien formés ; **graduations des règles** à plusieurs zooms, **cotes au
centimètre** sur un plan connu de 10 × 8 m, position du **soleil**), puis les **tests V2** (`tests/v2.ts` : calcul des escaliers
pour plusieurs hauteurs d'étage, garde-corps obligatoires détectés, 9 formes de toiture sur des plans rectangulaires, en L, T et U
sans trou ni chevauchement, alignement structurel entre niveaux, rampes, et les 3 exemples « R+1 de 4 chambres avec balcon et
toiture-terrasse accessible », « R+2 en L avec toiture 4 versants en tôle », « maison sur terrain en pente de 8 % » générés sans erreur), puis **tests du relais** avec de faux fournisseurs
(`tests/faux-ia.mjs` : épuisé, lent, en panne, JSON invalide, modèle introuvable, et 25 scénarios au hasard).

Le dossier `tests/` contient aussi un **faux serveur Gemini** (`faux-gemini.mjs`) et un test complet dans un
navigateur (`e2e.cjs`, nécessite Playwright) : il vérifie aussi les règles, les coordonnées du curseur, les
guides, la saisie d'une longueur de mur, l'export PDF, les outils 3D, la visite, le nombre d'images par
seconde en qualité Basse, et l'onglet **Dossier** (génération, perspectives, déplacement d'étiquette, exports
PDF / DXF / XLSX / IFC, toit-terrasse, notice rédigée par l'IA simulée). Les instructions sont en tête de chaque fichier.

La V1.11 ajoute `tests/import.ts` : un DXF de maison 3 chambres aux calques nommés (mm) et un DXF aux calques mal
nommés (cm, sans en-tête), un plan scanné, une photo prise de travers (redressée par 4 coins) et un croquis à la main
avec cotes, produits à partir du même plan connu (`tests/outils-import.ts`), plus la lecture par l'IA simulée. Pour
chacun : échelle juste à 2 % près sur la cote de façade, murs retrouvés (11/11), portes et fenêtres, pièces nommées, et
projet créé sans erreur bloquante, cotations, dossier et fiche de suivi. Le test navigateur importe les deux DXF, le
scan (processeur ralenti 4×), la photo, le croquis et la page 2 d'un PDF, demande l'accord avant la lecture par l'IA
(refus → décalque, accord → proposition, serveur sans clé → message), règle l'opacité du calque de fond. Les fichiers
d'essai se refont avec `npx tsx tests/fabriquer-essais-import.ts`.

La V1.10 ajoute `tests/variantes.ts` : T3 de 70 m², maison 4 chambres de 150 m² sur une parcelle de 20 × 25 m et
R+1 de 120 m² — au moins 3 variantes de familles et de formes différentes, chacune sans erreur, dans la tolérance de
surface (et dans la zone constructible sur la parcelle), coût de la comparaison égal au devis du dossier de chaque
variante, tableau, points forts et faibles, régénération, planche PDF, enregistrement dans le projet et choix d'une
variante. Le test navigateur (`e2e.cjs`) génère les variantes, met un favori, exporte la planche, choisit une
variante, recharge la page et vérifie le journal.

La V1.9 ajoute `tests/climat.ts` : règles et villes, ensoleillement, lecture du texte (véranda, cuisine dehors,
boutique sur la rue, « sans véranda »), les trois demandes types (« plain-pied 4 chambres avec véranda, cuisine
extérieure et magasin », sans parcelle et sur une parcelle de 20 × 25 m ; « R+1 avec boutique au rez-de-chaussée sur la
rue et logement à l'étage » ; « maison 3 chambres avec salon de réception et guérite ») : éléments présents, ventilation
traversante dans les chambres et le séjour, peu d'ouvertures à l'Est et à l'Ouest, débords, descentes, aucune pièce
polyvalente, surface dans la tolérance, aucune erreur ; et le R+1 de 120 m² à 3 chambres sans pièce polyvalente.

La V1.8 ajoute `tests/parcelle.ts` : saisie (rectangle, côtés et angles, bornes, DXF), zone constructible, puis six
parcelles types — 20 × 25 m (500 m²), 15 × 20 m (300 m²), parcelle d'angle avec deux voies et un arbre gardé, trapèze
irrégulier saisi par les coordonnées des bornes, parcelle en pente de 6 %, parcelle trop petite pour 150 m² de
plain-pied (avec ses trois solutions). Pour chacune : maison entièrement dans la zone constructible, entrée côté voie,
distances de l'assainissement respectées, surface dans la tolérance, aucune erreur au rapport ; puis les variantes
d'implantation, les alertes de la modification à la main et les planches du dossier (tableau, piquetage, mention).

Deux suites s'ajoutent depuis l'audit du 19 décembre 2026 : `tests/securite.ts` (origine, limite par minute,
taille, validation en français, en-têtes) et `tests/audit.ts` (un test par bug trouvé en ligne : chambres de T3,
surface inventée par l'IA, balcon / forme en L / pente imposés par le texte, surfaces du dossier, OBJ corrompu,
contraste des couleurs par défaut).

Version 1.7 : `tests/cotation.ts` (chaque famille de cotes sur le R+1 4 chambres, au 1/50 et au 1/100 : valeurs au
centimètre, chaînes fermées, aucun chevauchement, cotes associatives, 10 modes de l'outil Q) et `tests/suivi.ts`
(planche Normes et sa mention, source et date sur chaque ligne du devis, alerte d'ancienneté des prix, import et
export CSV, fiche de suivi avec 2 versions, repères de révision). Le test e2e vérifie aussi l'absence de l'onglet
Plan + 3D, les noms Couper et Ligne de coupe, le bordereau et le bouton « Créer une nouvelle version ».
`npx tsx tests/captures-v17.ts docs/essais` refait les captures de la version 1.7.

**Audit en ligne** (vraies IA, vrai navigateur, sur https://logiciel-archicad.vercel.app) — scripts relancables :

```bash
EN_LIGNE=1 node tests/e2e.cjs captures-en-ligne
```

```bash
node tests/audit-conceptions.cjs audit
```

```bash
node tests/audit-parcours.cjs audit docs/essais/audit-2026-12-19/projets/jonctions.json docs/essais/audit-2026-12-19/projets/projet-r1-4ch.json
```

```bash
node tests/audit-perf.cjs audit docs/essais/audit-2026-12-19/projets/projet-r2-l.json docs/essais/audit-2026-12-19/projets/projet-r1-4ch.json
```

```bash
node tests/audit-gros-plan.cjs audit docs/essais/audit-2026-12-19/projets/projet-r3.json
```

Le rapport complet de l'audit est dans `docs/essais/audit-2026-12-19/RAPPORT.md`.

Pour vérifier un fichier IFC exporté (après l'avoir glissé dans Codespaces) :

```bash
python outils/verifier_ifc.py mon-projet.ifc
```
→ Compte les murs, portes… et vérifie la conformité à la norme IFC4.

---

## 5. Ce qui est simplifié dans cette version 2

- **Jonctions de murs** : chaque mur est prolongé d'une demi-épaisseur à ses extrémités pour fermer les angles (pas de calcul de jonction exact).
- **Surfaces** : calculées sur le contour de la pièce tel qu'il est dessiné (en général l'axe des murs), et non sur la surface habitable exacte.
- **Façades et coupe** : dessin en aplats (sans ombres ni perspective), algorithme simple « du plus loin au plus proche ».
- **Portes, fenêtres et meubles** : volumes simples (boîtes et cylindres), sans texture photo : c'est voulu, pour rester fluide sur un petit ordinateur.
- **Modèles 3D importés** : couleur unie (textures ignorées), gardés seulement dans le navigateur où ils ont été importés.
- **Vérificateur** : règles de bon sens et valeurs par défaut courantes (dégagements, surfaces, accès, escaliers,
  garde-corps, pentes), pas une vérification réglementaire complète (PMR détaillé, sécurité incendie…).
  L'alignement structurel compare les murs porteurs (≥ 15 cm) et les poteaux d'un niveau à ceux du dessous ;
  il ne calcule pas les poutres ni les charges.
- **Cotations** : les chaînes automatiques ne concernent que les murs horizontaux et verticaux ; un texte de cote
  qui ne trouve aucune place libre est omis plutôt que de chevaucher (le nombre d'omissions est compté par les tests).
- **Normes** : les règles appliquées sont simplifiées ; voir la planche « Normes, hypothèses et limites ». Ces règles
  ne constituent pas une note de calcul.
- **3D** : matériaux par couleur et rugosité ; façades « N, S, E, O » nommées d'après le haut du plan ; la visite
  ne monte pas les escaliers ; en mode Nuit, seules quelques lumières sont réelles (2 en qualité Basse), les autres
  sont des halos ; les ombres des lampes ne sont pas calculées.
- **Escaliers** : géométrie schématique (marches en volumes simples, limons et mains courantes en barres) ; le
  balancement des marches dansantes suit une règle simple ; l'escalier est posé et orienté à la main (pas de
  rotation libre de chaque volée).
- **Toitures** : les plans en L sont découpés en rectangles (noues et arêtiers exacts pour les angles droits) ;
  un plan quelconque (murs en biais) est approché par ses rectangles ; la charpente est indicative (fermes et pannes
  à espacement fixe, sans calcul) ; la pente d'écoulement des terrasses est dessinée par des flèches (la dalle
  reste plane en 3D).
- **Terrain en pente** : plan incliné ou gauche défini par 4 altitudes, talus à pente fixe, un mur de soutènement
  droit par côté si la différence dépasse le seuil ; terrassement estimé sur une grille.
- **Générateur de plans** : maisons rectangulaires ou en L (pas encore de T ni de U générés automatiquement,
  même si les toitures et la vérification savent les traiter) ; escalier quart tournant ou droit par défaut,
  placé près de l'entrée ; quand une pièce est trop petite, certains meubles ne sont pas posés (le message les cite).
- **Compteurs des IA** : en mémoire du serveur tant qu'Upstash Redis n'est pas ajouté. La limite par utilisateur repose sur l'adresse IP.
- **Dossier de plans** : un plan par niveau, électricité par niveau, façades et coupes multi-niveaux ; plomberie et
  assainissement restent dessinés pour le rez-de-chaussée (les pièces d'eau d'étage sont superposées autant que
  possible) ; prédimensionnement forfaitaire (pas de descente de charges) ; plan de situation schématique.
- **Sauvegarde** uniquement dans le navigateur (et export .json manuel).

## 6. Feuille de route

- **V2** : (étages, escaliers, garde-corps, toitures variées, éclairage, pentes : faits) ; reste : cotes des murs en biais, sauvegarde en ligne (comptes utilisateurs), modèles 3D importés partagés entre ordinateurs.
- **V3** : (planches, métrés et devis : faits en 1.6 ; dossier multi-niveaux : fait en V2) plomberie d'étage, plans en T et en U générés, fond de carte du plan de situation, rendus réalistes.
- **V4** : vérification réglementaire plus poussée (accessibilité PMR, réglementation thermique, sécurité incendie), descente de charges détaillée.
