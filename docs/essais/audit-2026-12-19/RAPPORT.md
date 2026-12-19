# Audit complet d'Ossature — 19 décembre 2026 (après la V1.6)

Essais faits **en ligne** sur https://logiciel-archicad.vercel.app, avec les vraies clés et un vrai navigateur
(Chromium, rendu 3D logiciel sans carte graphique, donc plus lent qu'un vrai PC). Corrections publiées dans les
commits `c2b814b` (sécurité), `2de9e4f` (corrections de l'audit) et le commit final de l'audit. Captures et
données : ce dossier (`donnees/`, `projets/`, `*.png`).

## 1. Tableau récapitulatif

| Domaine | Point | État | Détail |
|---|---|---|---|
| Code | Build, types (`tsc`) | ✅ | Next 16.4.6, aucune erreur |
| Code | Lint | ⚠️ | `npm run lint` = `tsc` seulement, pas d'ESLint |
| Code | Tests unitaires et E2E | ✅ | 7 suites `npm test` + E2E local (faux Gemini) + E2E en ligne : tout passe |
| Code | `npm audit` | ✅ | 0 vulnérabilité ; mises à jour sûres faites (fflate, tsx, @types/react) |
| Code | Licences | ✅ | MIT, Apache-2.0, ISC, BSD ; LGPL seulement dans `sharp-libvips` (optionnel, images Next) ; aucune GPL/AGPL |
| Code | Secrets | ✅ | Aucun dans les fichiers ni l'historique git ; aucune clé ni adresse de fournisseur dans le JS du navigateur |
| IA | Test de chaque modèle | ⚠️ | 4 modèles sur 10 répondent vite (Groq ×2, Gemini Flash-Lite, Nemotron Lightning) ; NVIDIA Qwen, Kimi, GLM muets |
| IA | Épuisement par fournisseur | ✅ | Testé pour conception, retouche, discussion (12 cas) : le suivant prend le relais |
| IA | Règle des 80 % / capacité restante | ✅ | Tests du relais + page État des IA cohérente |
| IA | Compteurs Upstash après redéploiement | ✅ | Identiques avant / après (ex. Groq gpt-oss 5 requêtes / 14 932 tokens) ; journal conservé |
| IA | Cache | ✅ | Demande identique : 0 appel, 0,23 s |
| IA | Tout épuisé | ✅ | Message français avec heure de retour ; « Je dessine » utilisable |
| Parcours | Outils, raccourcis, annuler / rétablir, historique | ✅ | E2E local + en ligne |
| Parcours | Règles, guides, origine, coordonnées, longueur au clavier, cotes, grille, menu Affichage | ✅ | E2E |
| Parcours | Niveaux (ajout, duplication, changement, fantôme) | ✅ | |
| Parcours | Escaliers, garde-corps, toitures, éclairage, pente | ✅ | Rampes : seulement par les propriétés (pas d'outil) |
| Parcours | Bibliothèque, glisser-déposer, finitions, meuble sur mesure | ✅ | |
| Parcours | 6 conceptions | ✅ | Après corrections : surfaces dans la tolérance, chambres et balcon respectés |
| Parcours | Retouches, génie civil (avec étude de sol) | ✅ | Gemini Flash-Lite, 2 à 4 s |
| Parcours | 3D (vues, visite, jour / nuit, coupe animée, rayons X, toit, mobilier, mesure, qualité auto) | ✅ | |
| Parcours | Jonctions de murs L, T, X | ✅ | Pas d'interpénétration, image stable |
| Parcours | Façades et coupes multi-niveaux | ✅ | Repères de niveaux ajoutés (bug corrigé) |
| Parcours | Dossier R+1 4 chambres | ✅ | 41 planches, cartouche, échelles, visas, contrôle avant export, PDF / DXF / IFC / CSV / XLSX |
| Parcours | Métré / devis / maquette | ✅ | Portes 16 = 16, fenêtres 9 = 9, murs 453,18 m² = 453,18 ; total = somme des lignes ; surfaces identiques au rapport (bug corrigé) |
| Parcours | Personnalisation (5 thèmes, export / import) | ✅ | Contraste mini 4,59 à 5,08 |
| Parcours | Sauvegarde | ✅ | Rechargement immédiat sans perte (bug corrigé), export / import JSON identique |
| Qualité | Collisions, jonctions, escaliers, garde-corps, portes, fenêtres | ✅ | 0 erreur sur les 6 plans |
| Qualité | Superposition des pièces d'eau, alignement de structure | ⚠️ | Avertissements sur R+1 120 m² et R+2 en L |
| Performance | Démarrage, 2D, 3D, dossier avec CPU ×4 | ✅ | Voir § 6 |
| Performance | Lighthouse | ✅ | Après corrections : performance 81, accessibilité 100 (91 avant), bonnes pratiques 96, SEO 100 |
| Robustesse | Chrome / Edge | ✅ | Edge utilise le même moteur que Chromium (testé) |
| Robustesse | Firefox | ⚠️ | Non testé (pas de Firefox dans l'environnement d'essai) |
| Robustesse | 1366 × 768, 390 × 844 | ✅ | Pas de défilement horizontal |
| Robustesse | Gros plan R+3 (312 meubles) | ✅ | 3D à 10 images/s en rendu logiciel |
| Robustesse | Saisies invalides | ✅ | Virgule décimale corrigée |
| Robustesse | JSON corrompu / malveillant, OBJ corrompu / énorme | ✅ | OBJ corrompu corrigé |
| Robustesse | Hors connexion, réseau lent | ✅ | Message clair ; 3G : 0,8 s (cache chaud) |
| Sécurité | Limite par IP et par minute, contrôle d'origine | ✅ | Ajoutés (12 / min, Upstash) |
| Sécurité | Validation serveur | ✅ | Zod, messages en français |
| Sécurité | En-têtes | ✅ | nosniff, DENY, Referrer-Policy, Permissions-Policy, CSP de base (sans `script-src`) |
| Docs | LISEZMOI | ✅ | Mis à jour (sécurité, règles du texte, repères, tests d'audit) |

## 2. Bugs trouvés et corrigés (chacun avec un test qui échoue sans la correction)

| # | Bug (trouvé en ligne) | Correction | Test |
|---|---|---|---|
| 1 | Routes IA sans contrôle d'origine ni limite par minute ; aucun en-tête de sécurité | `lib/securite.ts` (origine, 12 appels / min / IP via Upstash, 3 Mo max), en-têtes dans `next.config.ts` | `tests/securite.ts` (38 vérifications, 23 échouaient) |
| 2 | Messages de validation en anglais (« Invalid option… ») | Zod en français, une seule langue embarquée | `tests/securite.ts`, `tests/audit.ts` |
| 3 | NVIDIA « DEGRADED function » : on changeait de fournisseur au lieu d'essayer l'identifiant de secours | Relais et bouton Tester passent à l'identifiant suivant | `tests/relais.ts` (faux fournisseur « dégradé ») |
| 4 | « T3 de 70 m² » : l'IA donnait 3 chambres → 81 m² (+15,7 %, hors tolérance) | Nombre de chambres du texte imposé (Tn = n−1, « 4 chambres », studio) | `tests/audit.ts` — en ligne après correction : 70,8 m² (+1,1 %) |
| 5 | Surface inventée par l'IA annoncée comme « demandée » (130 m², « +16,5 % ») | Seule une surface écrite devient une cible | `tests/audit.ts` |
| 6 | Message « surface demandée » sans surface demandée | Message corrigé | `tests/audit.ts` |
| 7 | Balcon, forme en L, terrasse, pente écrits mais écrasés par l'IA | Le texte prime | `tests/audit.ts` |
| 8 | Façades et coupes sans repères des niveaux intermédiaires | Repères ±0,00, altitude et nom de chaque niveau | `tests/v2.ts` (16 repères) |
| 9 | OBJ corrompu accepté avec des dimensions « NaN » | Refusé avec un message | `tests/audit.ts` |
| 10 | Dernier geste perdu si la page est rechargée moins de 0,4 s après | Sauvegarde sur `pagehide` | `tests/e2e.cjs` |
| 11 | Champs numériques : « 0,2 » devenait 2 m (1,5 m après bornage) dans un navigateur en anglais ; champ vide → minimum | Champ texte décimal, vide ou illisible ignoré, flèches ↑ ↓ gardées | `tests/e2e.cjs` |
| 12 | Dossier : 175 m² habitables contre 151,5 m² dans le rapport (édicule compté, escaliers non déduits) | Même calcul que le rapport | `tests/audit.ts` |
| 13 | Vert « Enregistré » à 4,37:1 (WCAG demande 4,5) ; bouton « Replier » dans la liste d'onglets (ARIA) | `--succes` #1b7f45 (5:1) ; liste d'onglets séparée | `tests/audit.ts` (contraste) |
| 14 | `z.locales.fr()` ajoutait toutes les langues de Zod au démarrage (+38 ko compressés) | Import de la seule langue française | `tests/audit.ts` |

## 3. Problèmes restants

### Bloquant
Aucun pour 3 à 5 utilisateurs accompagnés.

### Important
1. **Fiabilité des IA gratuites** : seuls Groq (gpt-oss, Qwen), Gemini Flash-Lite et Nemotron Lightning répondent vite.
   NVIDIA Qwen, Kimi et GLM ne répondent pas en 8 s ; chaque essai raté coûte 8 s. Groq atteint souvent sa limite de
   tokens par minute. *Recommandation* : retirer NVIDIA Qwen des routes (ou le mettre en fin), garder Nemotron, surveiller
   la page État des IA pendant l'essai ; prévoir une offre payante avant tout lancement public (NVIDIA : usage test seulement).
2. **Programmes pauvres sans surface demandée** (R+2 en L : 1 chambre par étage, cuisine de 30 m², 5 pièces polyvalentes).
   *Recommandation* : réduire l'emprise ou répartir les pièces quand il n'y a pas de cible (à décider : changement du générateur).
3. **Mention « Document indicatif »** : présente sur les 12 planches techniques, métrés et devis, absente des plans,
   façades et coupes (choix de la V1.6). *Recommandation* : l'ajouter dans le cartouche de toutes les planches.
4. **Firefox non testé** : à faire à la main avant l'essai (dessin, 3D, dossier PDF).
5. **Limite par IP** (12 / min, 40 conceptions / jour) : plusieurs utilisateurs derrière la même box ou un cybercafé
   la partagent. À surveiller ; augmenter si besoin (`REGLAGES`).

### Mineur
- Pas d'ESLint (seulement `tsc`).
- Next 16.5.3 disponible (non appliqué : version mineure, à faire hors audit).
- Pas d'outil pour dessiner une rampe (seulement par les propriétés).
- CSP sans `script-src` (Next injecte des scripts en ligne ; une CSP stricte demande des « nonces »).
- Structure : 2 avertissements sur le R+2 en L (cloisons d'étage sans appui) ; pièces d'eau non superposées sur le R+1 120 m².
- Certains meubles « non posés faute de place » (WC dans un WC de 1,4 m², lit 160 dans une chambre étroite).
- Un mur isolé dessiné sous un balcon, avec toiture-terrasse accessible, fait proposer un garde-corps sur le dessus du mur.
- Lighthouse : temps de blocage 730 ms au chargement (hydratation de l'atelier) ; texte de petite taille (règles, cotes).
- 3D en qualité Moyenne à 8 images/s en rendu logiciel : la qualité automatique redescend en Basse, c'est voulu.

## 4. Les 6 conceptions (en ligne, vraies IA)

| Demande | IA | Temps | Appels | Surface obtenue | Cible | Écart | Circulations | Erreurs |
|---|---|---|---|---|---|---|---|---|
| Studio de 30 m² | Groq gpt-oss-120b | 0,9 s | 1 | 30,0 m² | 30 | 0 % | 0 % | 0 |
| T3 de 70 m² (avant correction) | Groq Qwen | 8,2 s | 2 | 81,0 m² | 70 | +15,7 % ❌ | 13,3 % | 0 |
| T3 de 70 m² (après correction) | Groq gpt-oss-120b | 2,0 s | 1 | 70,8 m² | 70 | +1,1 % ✅ | 10,5 % | 0 |
| R+1 de 120 m² au total | Gemini Flash-Lite | 13,5 s | 4 | 60,6 + 60,4 = 121 m² | 120 | +0,8 % | 13,1 % | 0 |
| R+1 4 ch. + balcon + toiture-terrasse (avant) | Gemini Flash-Lite | 70,7 s | 3 | 151,5 m² | « 130 » inventé par l'IA | — | 11,9 % | 0 |
| R+1 4 ch. + balcon + toiture-terrasse (après) | NVIDIA Nemotron 3 Ultra | 13,1 s | 2 | 64,2 + 64,2 = 128,4 m², 4 chambres, balcon | aucune (non demandée) | — | 11,1 % | 0 |
| R+2 en L, 4 versants tôle | Groq gpt-oss-120b | 1,5 s | 1 | 232,7 m² | aucune | — | 7,1 % | 0 (2 avert. structure) |
| Terrain en pente de 8 % | Gemini Flash-Lite | 1,3 s | 2 | 86,8 m² | aucune | — | 12,3 % | 0 |

Retouches : R+2 « ajoute une fenêtre dans la chambre 1 » → Flash-Lite 3,5 s, 12 → 13 fenêtres, 0 erreur ;
pente « carrelage 60×60 dans le séjour » → Flash-Lite 4,3 s, 0 erreur. Génie civil : 2 réponses Flash-Lite (2,3 et
2,4 s), la 2e tient compte de l'étude de sol. Qualité des plans (`donnees/qualite.json`) : aucun chevauchement de
murs, escalier 17 × 17,4 cm, giron 28 cm, Blondel 62,8 cm, échappée 2,10 m, aucun garde-corps manquant, chaque pièce
a une porte, chaque chambre et séjour une fenêtre.

## 5. Fournisseurs (bouton « Tester » en ligne)

| Fournisseur | Modèle | Résultat | Temps | Remarque / remplacement proposé |
|---|---|---|---|---|
| Groq | gpt-oss-120b | ✅ | 0,34 s | Limite 8 000 tokens / min souvent atteinte |
| Groq | Qwen 3.8 27B | ✅ | 0,12 s | Limite 7 000 tokens d'entrée / min |
| Gemini | Flash-Lite | ✅ | 0,5 s | Le plus fiable en retouche et discussion |
| Gemini | Flash | ⚠️ | 2,7 s (1er morceau) | Dépasse parfois 8 s aux heures de pointe |
| NVIDIA | Nemotron 3 Ultra | ⚠️ | — | « DEGRADED » → secours Nemotron 3.5 Lightning ✅ 0,18 s (corrigé) |
| NVIDIA | Qwen4-35B | ❌ | > 25 s | Retirer des routes ou mettre en dernier |
| NVIDIA | Kimi K3.1 Pro | ❌ | > 8 s | Déjà hors des routes |
| NVIDIA | GLM-5.3-flash | ❌ | > 8 s | Déjà hors des routes |
| OpenRouter | gemma-4-31b:free | ❌ | — | 429 chez l'hébergeur (saturé) |
| Z.ai | GLM-4.7-Flash | ⚠️ | 0,4 s (429) puis 0,6 s | Surchargé une fois sur deux ; `glm-5.3-flash` payant |

## 6. Performances (ordinateur modeste simulé : processeur ralenti ×4, rendu 3D logiciel)

| Mesure | Résultat |
|---|---|
| JavaScript au démarrage | 343 ko transférés (1,1 Mo décompressé, 13 fichiers), CSS 9 ko |
| Atelier utilisable (CPU ×4) | 0,6 s (premier affichage 0,2 s) |
| Plan 2D du R+2 (CPU ×4) | zoom 58 images/s, déplacement 49 à 57 images/s |
| 3D du R+2 en qualité Basse | 15,6 à 16,7 images/s (CPU ×4), 18,8 sans ralentissement ; Moyenne 8 images/s ; 73 appels de dessin, 9 k triangles |
| 3D du R+3 meublé (312 meubles) | 10,4 images/s (CPU ×4), 226 appels de dessin, 36 k triangles |
| Dossier du R+1 4 chambres (CPU ×4) | 41 planches en 10,9 à 11,3 s ; PDF 41 pages, 0,7 Mo, en 0,4 s |
| Lighthouse (mobile) | Avant : performance 82, accessibilité 91. Après corrections : performance 81, **accessibilité 100**, bonnes pratiques 96, SEO 100 ; FCP 1,0 s, LCP 1,1 s, CLS 0 |

La 3D est sous 30 images/s **uniquement parce que l'essai se fait sans carte graphique** (rendu logiciel). Pistes si
de vrais PC modestes restent sous 30 images/s en Basse : fusionner le mobilier par matériau (le R+3 passe de 73 à 226
appels de dessin à cause des meubles), simplifier les meubles lointains, limiter la résolution (pixel ratio 1) en Basse.

## 7. Avis : prêt pour 3 à 5 vrais utilisateurs ?

**Oui, pour un essai accompagné.** Les parcours principaux marchent en ligne sans erreur JavaScript : dessin, IA,
3D, dossier, sauvegarde. Les surfaces demandées sont respectées. Les routes serveur sont protégées et aucune clé n'est
exposée. Avant de commencer :
1. Tester rapidement dans **Firefox**.
2. Dire aux utilisateurs que les plans sont **indicatifs** (la mention manque sur les plans d'architecture, voir § 3)
   et d'**exporter la sauvegarde .json** (le projet ne vit que dans leur navigateur).
3. Surveiller la page **État des IA** pendant l'essai, car les quotas gratuits sont justes pour 5 personnes actives.
   Retirer NVIDIA Qwen des routes pour éviter des attentes de 8 s.
