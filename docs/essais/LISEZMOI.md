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
| Plan + 3D | — | `apres-v1.5-plan-et-3d.png` |

Performances mesurées (test e2e, Chromium sans carte graphique, rendu logiciel SwiftShader, fenêtre 1366 × 768) :
qualité Basse ≈ 30 images/s en rotation continue ; projet d'exemple : 18 appels de dessin ; maison de 120 m² :
31 à 33 appels de dessin pour 58 éléments, environ 3 000 triangles. Aucun rendu quand rien ne bouge.

## Version 1.6 — dossier complet de plans du T3 type

`dossier-T3-type.pdf` : dossier généré dans le navigateur (Chromium) pour le programme « T3 de 70 m² »
(3 pièces principales, 63,27 m² habitables, 74,58 m² d'emprise), après « Valider le projet » → « Générer le dossier », sans aucun appel à l'IA :
31 planches A3 (index, architecture, plans techniques indicatifs, finitions, perspectives 3D, surfaces, métré,
devis estimatif de 17,4 millions de FCFA imprévus compris avec les prix par défaut, notice). Génération des planches :
0,7 s ; perspectives 3D : quelques secondes en rendu logiciel. PDF vectoriel de 440 ko.
