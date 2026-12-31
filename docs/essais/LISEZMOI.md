# Essais réels en ligne

Conceptions lancées sur https://logiciel-archicad.vercel.app avec les vraies clés, par le script
`tests/essai-en-ligne.cjs` (`node tests/essai-en-ligne.cjs <dossier>`).

## 18 décembre 2026 — « maison de plain-pied de 120 m², 3 chambres, salon ouvert sur la cuisine, 2 salles d'eau »

| | 1er essai | 2e essai (après correction) |
|---|---|---|
| IA qui a répondu | Groq gpt-oss-120b | Groq gpt-oss-120b |
| Temps total (navigateur) | 11,5 s | 10,6 s |
| Appels à l'IA | 4 (2 DeepSeek en fin de vie, Kimi muet 8 s, Groq) | 2 (Kimi muet 8 s, Groq) |
| Vérification | 0 erreur, 1 conseil | 0 erreur, 3 conseils |
| Corrections automatiques | 0 | 0 |
| Meubles non posés (faute de place) | canapé 3 places, 2 armoires | 1 table de chevet |
| Cuisine ouverte | **non** : cloison et porte entre séjour et cuisine | oui : une pièce « Séjour-cuisine » de 60,7 m² |

- `2026-12-18-maison-120m2-v1-cuisine-fermee.png` : 1er essai (défaut corrigé depuis).
- `2026-12-18-maison-120m2-plan2d.png` et `-atelier.png` : 2e essai.
- `2026-12-18-maison-120m2-resultat.json` : réponse détaillée du 2e essai (journal du relais, rapport).

## Version 1.5 — 3D plus claire et mesures dans « Je dessine » (avant / après)

Même projet (la maison de 120 m² ci-dessus), même fenêtre de 1500 × 900.
Les captures « avant » viennent du site en ligne (version 1.4) ; les captures « après » de la version 1.5
dans Chromium sans carte graphique (rendu logiciel SwiftShader), qualité forcée sur « Moyenne », soleil à 15 h 30
le 18 décembre à Porto-Novo.

| | Avant (1.4) | Après (1.5) |
|---|---|---|
| Plan 2D | `avant-v1.5-plan2d.png` | `apres-v1.5-plan2d.png` : règles, repère, cotes d'ensemble, chaînes de cotes, cotes des pièces, échelle et nord, coordonnées du curseur |
| 3D | `avant-v1.5-3d.png` | `apres-v1.5-3d.png` : arêtes nettes, ombres du soleil, vitrages transparents, vues rapides et outils |
| 3D par catégorie | — | `apres-v1.5-3d-categories.png` (avec la légende) |
| Coupe 3D | — | `apres-v1.5-3d-coupe.png` |
| Plan + 3D | — | `apres-v1.5-plan-et-3d.png` (onglet retiré en version 1.7, capture gardée pour l'historique) |

Performances mesurées (test e2e, Chromium sans carte graphique, rendu logiciel SwiftShader, fenêtre 1366 × 768) :
qualité Basse ≈ 30 images/s en rotation continue ; projet d'exemple : 18 appels de dessin ; maison de 120 m² :
31 à 33 appels de dessin pour 58 éléments, environ 3 000 triangles. Aucun rendu quand rien ne bouge.

## Version 1.6 — dossier complet de plans du T3 type

`dossier-T3-type.pdf` : dossier généré dans le navigateur (Chromium) pour le programme « T3 de 70 m² »
(3 pièces principales, 63,27 m² habitables, 74,58 m² d'emprise), après « Valider le projet » → « Générer le dossier », sans aucun appel à l'IA :
31 planches A3 (index, architecture, plans techniques indicatifs, finitions, perspectives 3D, surfaces, métré,
devis estimatif de 17,4 millions de FCFA imprévus compris avec les prix par défaut, notice). Génération des planches :
0,7 s ; perspectives 3D : quelques secondes en rendu logiciel. PDF vectoriel de 440 ko.

## Version 1.7 — cotations, normes, prix sourcés et suivi (R+1 4 chambres)

Captures produites par `npx tsx tests/captures-v17.ts docs/essais` sur le projet R+1 de 4 chambres
(`audit-2026-12-19/projets/projet-r1-4ch.json`), avec deux versions figées (A, B), quelques prix relevés
(sources d'essai, dont un de plus de 6 mois) et une fenêtre modifiée après l'indice B.

| Fichier | Contenu |
|---|---|
| `v1.7-plan-cote.png` | Plan du RDC au 1/50 : 3 chaînes extérieures, cotes intérieures, ouvertures « l × h, all. », repères PO/FE, niveaux, HSP, surfaces, escalier, repère de révision C |
| `v1.7-facade-cotee.png` | Façade cotée : chaîne verticale des niveaux et de la toiture, sol → allège → linteau → plafond |
| `v1.7-planche-normes.png` | Planche « Normes, hypothèses et limites » (hypothèses du projet, règles, références, conformité) |
| `v1.7-devis-avec-sources.png` | Devis : date, indice, validité, période des relevés, sources, alertes, source et date par ligne |
| `v1.7-fiche-de-suivi.png` | Fiche de suivi : versions A et B, indice C en cours, vérification, prix, visas, journal |
| `v1.7-projet-suivi.json` | Le projet utilisé (à recharger avec « Ouvrir ») |

## Version 2 — bâtiments à étages, escaliers, garde-corps, toitures, éclairage, pentes

Projets produits **par le générateur, sans IA** (`programmeDepuisTexte` puis `genererPlan`, 1re variante), à partir
des trois exemples de la demande ; chacun sort avec **0 erreur** au rapport de vérification. Captures prises dans
Chromium sans carte graphique (rendu logiciel SwiftShader, qualité Basse automatique, 13 à 20 images par seconde
même pour le R+2 dans ces conditions défavorables).

| Fichier | Contenu |
|---|---|
| `v2-r1-4-chambres-terrasse.json` | « R+1 de 4 chambres avec balcon et toiture-terrasse accessible » (projet à recharger avec « Ouvrir ») |
| `v2-r2-en-L-4-versants.json` | « R+2 en L avec toiture 4 versants en tôle » |
| `v2-terrain-pente-8.json` | « maison sur terrain en pente de 8 % » (rampe PMR, talus, terrassement) |
| `v2-r2-vue-eclatee.png` | Le R+2 en L en **vue éclatée** (bouton « Éclater ») : RDC, R+1, R+2 et la toiture écartés |
| `v2-toiture-4-versants-plan-en-L.png` | Toiture 4 versants sur plan en L : arêtiers, noue, débords de 60 cm, descentes |
| `v2-toiture-terrasse-accessible.png` | Toiture-terrasse accessible : garde-corps à barreaudage à 1,00 m, édicule d'escalier, balcon |
| `v2-toiture-papillon.png` | Toiture papillon en bac aluminium (R+1) |
| `v2-escalier-garde-corps.png` | Escalier quart tournant, main courante et **garde-corps de trémie** (RDC isolé) |
| `v2-mode-nuit.png` | Mode **Nuit** : lumières intérieures, halos, appliques et bornes de jardin |
| `v2-terrain-en-pente.png` | Terrain en pente de 8 % : plateforme, talus, rampe d'accès avec main courante |
| `v2-plan-niveaux.png` | Plan 2D du R+1 avec le sélecteur de niveau et le niveau inférieur en transparence |

## Essais des IA en ligne — 19 décembre 2026

Tests faits **sur le site en ligne** (https://logiciel-archicad.vercel.app), avec les vraies clés de Vercel, par le
bouton **« Tester »** de la page « État des IA » (capture `2026-12-19-etat-ia-tests.png`). Temps : premier morceau / total.

| Fournisseur | Modèle | Résultat | Temps | Remarque |
|---|---|---|---|---|
| Groq | `qwen/qwen3.8-27b` | OK | 0,09 / 0,09 s | Le plus rapide ; 7 000 tokens d'entrée par minute |
| Groq | `openai/gpt-oss-120b` | OK | 0,29 / 0,32 s | |
| Gemini | Flash-Lite `gemini-flash-lite-latest` | OK | 0,41 / 0,44 s | `gemini-3.5-flash-lite` OK aussi (0,54 s) ; 2.5 : 404 |
| NVIDIA | Nemotron 3 Ultra `nvidia/nemotron-3-ultra-550b-a55b` | OK | 0,57 / 0,68 s | **Remplace DeepSeek V4** |
| NVIDIA | DeepSeek V4 (`deepseek-v4-pro`, `deepseek-v4.1-flash`) | Échec 410 | — | Fin de vie (08/2026 et 11/2026), plus au catalogue |
| NVIDIA | Qwen `qwen/qwen4-35b-a3b` | OK | 0,60 / 2,29 s | |
| NVIDIA | Kimi `moonshotai/kimi-k3.1-pro` | Délai | > 8 s (et > 40 s) | Retiré du relais |
| NVIDIA | GLM-5 `z-ai/glm-5.3-flash` | Délai | > 8 s (et > 40 s) | Retiré du relais |
| OpenRouter | `nvidia/nemotron-3-ultra-550b-a55b:free` | OK | 0,56 / 2,03 s | `z-ai/glm-5.3:free` : 429, hébergeur saturé |
| Gemini | Flash `gemini-flash-latest` | Délai | > 8 s | Avant : 503 « forte demande » ; gardé en secours |
| Z.ai | `glm-4.7-flash` | Échec 429 | — | « Rate limit reached » / « surchargé » ou muet, réflexion désactivée ; placé en dernier |

### Trois vraies demandes

| Demande | IA qui a répondu | Temps | Appels à l'IA |
|---|---|---|---|
| Conception « maison R+1 de 120 m², 3 chambres, salon ouvert sur la cuisine, 2 salles d'eau, toiture 4 versants en tôle » | Groq gpt-oss-120b | 2,5 s (1,7 s côté serveur) | 1 (les essais suivants : 0, servis par le cache) |
| Retouche « ajoute une fenêtre dans la chambre 2 » | Gemini Flash-Lite (Groq Qwen sauté : limite de 7 000 tokens/min) | 2,0 s (1,7 s côté serveur) | 1 |
| Discussion « quelles fondations pour un R+1 sur sol argileux ? » | Groq Qwen (qwen3.8-27b) | 3,4 à 4,3 s selon l'essai | 1 |

Résultat de la conception (0 erreur, 1 conseil) : `2026-12-19-r1-120m2-plan2d.png` (rez-de-chaussée, 9,83 × 9,33 m)
et `2026-12-19-r1-120m2-3d.png` (toiture 4 versants). La fenêtre de la retouche est bien posée dans la Chambre 2
(mur sud, à 3,68 m).

## Respect des surfaces — 19 décembre 2026

Avant : « maison R+1 de 120 m² » donnait environ 183 m² (couloir et palier sur toute la largeur, environ 20 m² chacun).
Après (surface habitable entre faces des murs, hors escaliers ; tests `tests/surfaces.ts`, variante 1) :

| Demande | Cible | Par niveau | Total | Écart | Circulations | Erreurs |
|---|---|---|---|---|---|---|
| Studio de 30 m² | 30 m² | 30,3 | 30,3 m² | +1,0 % | 0 % | 0 |
| T3 de 70 m² | 70 m² | 71,8 | 71,8 m² | +2,6 % | 10,4 % | 0 |
| R+1 de 120 m² (au total) | 120 m² | 61,8 + 61,2 | 123,0 m² | +2,5 % | 12,9 % | 0 |
| R+1 de 120 m² par niveau | 240 m² | 124,0 + 123,8 | 247,8 m² | +3,3 % | 11,0 % | 0 |
| R+2 de 200 m² | 200 m² | 68,7 + 68,9 + 68,9 | 206,5 m² | +3,3 % | 14,2 % | 0 |

Les trois variantes de chaque cas sont dans la tolérance (−5 % à +10 %), avec des circulations sous 15 %.

![Bloc Surfaces du rapport pour une maison R+1 de 120 m²](2026-12-19-bilan-surfaces-r1-120m2.png)

![Capacité restante aujourd'hui (page État des IA, serveur de test)](2026-12-19-capacite-restante.png)

## V1.8 — Projet sur une vraie parcelle (30 décembre 2026)

Six parcelles types testées par `tests/parcelle.ts` : 20 × 25 m (500 m²), 15 × 20 m (300 m²), parcelle d'angle avec deux
voies et un arbre gardé, trapèze irrégulier saisi par les coordonnées des bornes (repère du géomètre), parcelle en pente
de 6 %, parcelle trop petite (18 × 20 m pour 150 m² de plain-pied : trois solutions proposées, chacune implantée sans
erreur). Pour chacune : maison entièrement dans la zone constructible, entrée côté voie, distances de la fosse et du
puisard respectées, surface dans la tolérance, aucune erreur au rapport.

![Saisie de la parcelle (onglet Ma parcelle)](v1.8-saisie-parcelle.png)

![Maison conçue et implantée : zone constructible, distances aux limites en direct](v1.8-maison-implantee-plan2d.png)

![Variantes d'implantation sans nouvel appel à l'IA](v1.8-variantes-implantation.png)

![3D : parcelle, voie, clôture, portail, aménagements](v1.8-3d-cloture-amenagements.png)

![Plan de situation (parcelle d'angle)](v1.8-plan-de-situation.png)

![Plan de masse : bornes, limites cotées, reculs, tableau des surfaces](v1.8-plan-de-masse.png)

![Plan d'implantation : coordonnées des angles dans le repère du géomètre, rattachement aux bornes](v1.8-plan-implantation-piquetage.png)


## V1.9 — Conception adaptée au Bénin et au climat tropical (31 décembre 2026)

Trois demandes, générées sans IA (secours en code) et vérifiées par `tests/climat.ts` :

| Demande | Éléments demandés | Ventilation traversante | Vitrages Est-Ouest | Pièce polyvalente | Erreurs | Confort |
|---|---|---|---|---|---|---|
| Plain-pied 4 chambres avec véranda, cuisine extérieure et magasin, parcelle 20 × 25 m | varangue, cuisine extérieure, magasin | 6 / 6 pièces | 78 % (orientation imposée par la parcelle, signalée ; toutes protégées) — 18 % sans parcelle | aucune | 0 | 84 / 100 (92 sans parcelle) |
| R+1 avec boutique au RDC sur la rue et logement à l'étage | boutique (porte sur la rue), logement au R+1 | 4 / 4 | 19 % | aucune | 0 | 93 / 100 |
| Maison 3 chambres avec salon de réception et guérite, parcelle 20 × 25 m | salon de réception, guérite en limite de voie | 6 / 6 | 22 % | aucune | 0 | 93 / 100 |

Le R+1 de 120 m² à 3 chambres ne contient plus de pièce polyvalente (3 variantes, de +2,3 % à +5,5 %).

![Plain-pied 4 chambres sur parcelle : plan et rapport « Confort climatique »](v1.9-1-plain-pied-4ch-veranda-plan-rapport.png)

![Varangue et cuisine extérieure en 3D, étude d'ensoleillement (équinoxe, 16 h)](v1.9-1-plain-pied-4ch-veranda-3d-soleil.png)

![R+1 avec boutique sur la rue : rez-de-chaussée](v1.9-2-r1-boutique-plan-rapport.png)

![R+1 avec boutique : 3D et soleil](v1.9-2-r1-boutique-3d-soleil.png)

![Maison avec salon de réception et guérite](v1.9-3-salon-reception-guerite-plan-rapport.png)

![Salon de réception et guérite : 3D et soleil](v1.9-3-salon-reception-guerite-3d-soleil.png)

![Bloc « Confort climatique » du rapport](v1.9-3-salon-reception-guerite-confort-climatique.png)

Limites connues : sur une parcelle étroite (zone constructible de moins de 16 m de large pour 4 chambres de plain-pied),
les façades principales sont à l'Est et à l'Ouest ; au rez-de-chaussée d'un R+1 avec boutique, la place laissée par
l'emprise de l'étage va au magasin (réserve de 17 m² environ).

## V1.10 — Variantes et comparaison (31 décembre 2026)

Trois programmes types, variantes générées en code sans appel à l'IA (serveur sans clé), vérifiées par
`tests/variantes.ts` et le test navigateur :

| Programme | Variantes proposées (toutes sans erreur, surface dans la tolérance) | Écartée | Coût estimé (FCFA, imprévus compris) |
|---|---|---|---|
| T3 de 70 m² | compacte (+2,6 %), en L (+9,9 %), à étage R+1 (+5,9 %) | patio : +37,6 % de surface (programme trop petit pour deux ailes) | 20,7 M · 22,6 M · 21,3 M |
| Maison 4 chambres de 150 m², parcelle 20 × 25 m | compacte de plain-pied, en L (R+1), à étage (R+1) ; jardin restant 288 / 367 / 368 m² | patio : ne tient pas dans la zone constructible de 14 m | 42,2 M · 39,4 M · 37,7 M |
| R+1 de 120 m² | compacte (R+1), en L (R+1), à patio, de plain-pied | — | 28,8 M · 29,1 M · 31,9 M · 29,5 M |

Le coût de chaque colonne est égal, au franc près, au devis du dossier de la variante (même métré, même bordereau).
Prix : prix d'exemple du 19/12/2026, à vérifier auprès d'entreprises locales.

![T3 : trois variantes côte à côte (favori sur la maison en L)](v1.10-1-t3-70m2-comparaison.png)

![Maison 4 chambres sur parcelle : comparaison avec stationnement et jardin restant](v1.10-2-4ch-150m2-parcelle-comparaison.png)

![R+1 de 120 m² : quatre familles, dont la maison à patio](v1.10-3-r1-120m2-comparaison.png)

![Tableau de comparaison (R+1)](v1.10-3-r1-120m2-tableau.png)

![Variante choisie : elle devient le projet en cours](v1.10-3-r1-120m2-variante-choisie.png)

Planches PDF « Comparaison des variantes » : `v1.10-1-t3-70m2-comparaison-variantes.pdf`,
`v1.10-2-4ch-150m2-parcelle-comparaison-variantes.pdf`, `v1.10-3-r1-120m2-comparaison-variantes.pdf`.

Corrigé en passant : « maison 4 chambres de 150 m² » était lu comme la surface d'une chambre (aucune surface
demandée) ; un plan « en L » de plain-pied était dessiné en rectangle (seuls les bâtiments à étage avaient l'aile).

Vérification en ligne avec un vrai programme d'IA (Groq) pour « R+1 de 120 m² avec 3 chambres » (3 salles d'eau,
terrain supposé de 15 × 20 m) : la première publication ne proposait que 2 variantes (plain-pied refusé par le
terrain supposé, puis hors tolérance). Corrigé : terrain supposé levé pour la variante (et signalé), répartition
de surface reprise avec des pièces plus petites ; ce programme est gardé dans `tests/donnees/programme-ia-r1-120m2.json`
(3 variantes : compacte R+1, patio, plain-pied ; le L R+1 reste hors tolérance à +12,8 % — 3 chambres et 3 salles
d'eau à l'étage imposent une largeur minimale). Le contrôle de passage de 90 cm entre les meubles a été accéléré
(même résultat) : un T3 meublé passe de 115 s à moins de 10 s pour ses variantes.

## V1.11 — Partir d'un plan existant (31 décembre 2026)

Même plan connu (maison 3 chambres : 11 murs, 8 portes, 11 fenêtres, 8 pièces, façade de 10,85 m) importé sous cinq
formes, vérifié par `tests/import.ts` et le test navigateur :

| Fichier | Échelle sur la cote de façade | Murs | Portes | Fenêtres | Pièces nommées | Erreurs bloquantes | Analyse |
|---|---|---|---|---|---|---|---|
| DXF, calques nommés (mm) | 10,850 m (0,00 %) | 11/11 | 8/8 | 11/11 | 8/8 | 0 | 28 ms |
| DXF, calques « 0 », « Calque2 »… (cm, sans en-tête) | 10,850 m (0,00 %) | 11/11 | 8/8 | 11/11 | 8/8 | 0 | 35 ms |
| Plan scanné (PNG, 2 points calés) | 10,880 m (0,28 %) | 11/11 | 8/8 | 11/11 | 8/8 | 0 | 234 ms |
| Photo prise de travers (JPG, 4 coins) | 10,850 m (0,00 %) | 11/11 | 8/8 | 10/11 | 8/8 | 0 | 289 ms |
| Croquis à la main avec cotes | 10,890 m (0,37 %) | 11/11 | 8/8 | 11/11 | 8/8 | 0 | 150 ms |
| Lecture par l'IA (réponse simulée) | 10,850 m (0,00 %) | 11/11 | 8/8 | 11/11 | 8/8 (noms lus par l'IA) | 0 | — |

Dans le navigateur, avec un processeur ralenti 4× (ordinateur modeste type Core i3), l'analyse du scan prend moins
d'une seconde, avec l'indicateur de progression par étape. Sur la photo, une fenêtre est manquée et une fausse
fenêtre peut apparaître : elles se corrigent dans l'écran de vérification (« Écarter cet élément »).

![Correspondance des calques et contrôle de l'échelle](v1.11/v111-01-dxf-calques.png)

![Résultat proposé en surbrillance (DXF), mur sélectionné avec ses poignées](v1.11/v111-02-dxf-verification.png)

![Projet créé, dessin d'origine en calque de fond, opacité réglable](v1.11/v111-03-dxf-projet.png)

![Projet importé en 3D](v1.11/v111-04-dxf-3d.png)

![Plan scanné : calage de l'échelle par deux points](v1.11/v111-05-scan-calage.png)

![Plan scanné : vérification](v1.11/v111-06-scan-verification.png)

![Photo prise de travers : les 4 coins](v1.11/v111-07-photo-coins.png)

![Photo redressée](v1.11/v111-08-photo-redressee.png)

![Croquis à la main : vérification](v1.11/v111-09-croquis-verification.png)

![Accord demandé avant l'envoi à l'IA](v1.11/v111-10-accord-ia.png)

![Proposition de l'IA (simulée) par-dessus l'image](v1.11/v111-11-ia-verification.png)

![Refus : décalque à la main sur le calque de fond](v1.11/v111-12-decalque.png)

![IA indisponible : le décalque reste possible](v1.11/v111-13-ia-indisponible.png)

Fichiers d'origine : `v1.11/plan-scan.png`, `v1.11/photo-de-travers.jpg`, `v1.11/plan-croquis.png` (et les DXF dans
`tests/donnees/import/`).

Corrigé en passant : les corrections automatiques plantaient quand un mur n'avait plus de place libre pour une
porte d'entrée ; un meuble nommé « armoire 2 portes » n'est plus pris pour une porte.

**En ligne (31 décembre 2026, vraie IA de lecture d'images, après accord)** : page 2 du PDF d'essai, échelle calée sur la
façade. Réponse en 3,8 s : 10 murs sur 11, 5 portes sur 8, 10 fenêtres sur 11, les 8 noms de pièces, et la cote de
façade lue à 10,85 m (écart 0,0 % avec l'échelle calée). Le mur entre le dégagement et le séjour est proposé décalé
et incomplet : sans correction, le séjour n'est pas fermé (7 pièces créées). La lecture automatique sans envoi trouve
ce même plan complet ; la lecture par l'IA sert surtout aux croquis et photos difficiles et aux noms de pièces, et
se corrige toujours dans l'écran de vérification. Le DXF aux calques mal nommés donne en ligne 11 murs, 8 portes,
11 fenêtres et 8 pièces ; aucune erreur JavaScript.

![Proposition de la vraie IA en ligne, par-dessus la page 2 du PDF](v1.11/v111-14-ia-en-ligne.png)

Corrigé après la première publication : le « worker » de pdf.js n'était pas publié (l'hébergeur ne lance pas le
script de copie) ; il est désormais suivi dans `public/`.
