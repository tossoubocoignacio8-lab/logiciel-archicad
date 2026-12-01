# Logiciel d'architecture : la base du projet

Ce projet crée une **pièce en 3D avec Python**, puis l'**affiche dans une page web**
publiée sur Vercel. C'est la première brique de votre futur logiciel d'architecture.

```
generer_modele.py  ──►  public/modeles/piece.ifc  ──►  page web 3D (Vercel)
   (Python)               (la maquette BIM)            (Vite + three.js + web-ifc)
```

---

## 1. À quoi sert chaque fichier

| Fichier / dossier | À quoi il sert |
|---|---|
| `generer_modele.py` | Le script Python qui fabrique la pièce (4 murs, dalle, porte, fenêtre). **Les dimensions sont en haut du fichier.** |
| `public/modeles/piece.ifc` | La maquette créée par le script (format IFC, lisible aussi par ArchiCAD, Revit…). Elle est enregistrée dans GitHub car Vercel ne sait pas lancer Python. |
| `index.html` | La page web (titre, zone 3D, panneau des propriétés). |
| `src/main.js` | Le programme de la page : il lit le fichier IFC, le dessine en 3D et affiche les propriétés quand on clique. |
| `src/style.css` | L'apparence de la page (couleurs, panneaux). |
| `scripts/copier-wasm.js` | Copie le « moteur » `web-ifc.wasm` dans `public/wasm/` pour qu'il soit en ligne. Lancé automatiquement. |
| `package.json` | La liste des bibliothèques de la page web et les commandes `npm run …`. |
| `vite.config.js` | Réglages de Vite, l'outil qui construit la page. |
| `vercel.json` | Réglages de Vercel (comment construire et publier le site). |
| `requirements.txt` | La liste des bibliothèques Python (IfcOpenShell). |
| `.devcontainer/devcontainer.json` | Réglages de GitHub Codespaces : Python, IfcOpenShell et Node.js s'installent tout seuls. |
| `.gitignore` | Les dossiers à ne pas envoyer sur GitHub (ils sont recréés automatiquement). |

---

## 2. Ouvrir le projet dans Codespaces (depuis Chrome)

1. Sur la page GitHub du dépôt, cliquez sur le bouton vert **Code**.
2. Onglet **Codespaces** → **Create codespace on main**.
3. Patientez quelques minutes : Python, IfcOpenShell et Node.js s'installent tout seuls.
4. Le terminal se trouve en bas de l'écran (sinon : menu ☰ → **Terminal** → **New Terminal**).

---

## 3. Modifier la pièce et voir le résultat

### Étape 1 — Changer les dimensions

Ouvrez `generer_modele.py`. En haut du fichier, changez les valeurs, par exemple :

```python
LONGUEUR_PIECE = 6.0       # au lieu de 5.0
LARGEUR_PIECE = 4.5        # au lieu de 4.0
```

Enregistrez avec **Ctrl + S**.

### Étape 2 — Relancer le script Python

```bash
python generer_modele.py
```

→ Recrée le fichier `public/modeles/piece.ifc` avec les nouvelles dimensions.

### Étape 3 — Voir le résultat tout de suite (dans Codespaces)

```bash
npm run dev
```

→ Démarre la page web en mode « test ». Une fenêtre propose d'ouvrir le port **5173** :
cliquez sur **Ouvrir dans le navigateur**. Pour arrêter, revenez dans le terminal et tapez **Ctrl + C**.

### Étape 4 — (Facultatif) Vérifier que le site se construit sans erreur

```bash
npm run build
```

→ Prépare la version finale du site dans le dossier `dist/`, comme le fera Vercel.
Si le message se termine par `built in …`, tout va bien.

### Étape 5 — Publier en ligne

Ces trois commandes envoient vos changements sur GitHub ; Vercel met alors le site à jour tout seul (1 à 2 minutes).

```bash
git add .
```

→ Prépare tous les fichiers modifiés.

```bash
git commit -m "Nouvelles dimensions de la pièce"
```

→ Enregistre une « version » avec un petit message qui décrit le changement.

```bash
git push
```

→ Envoie cette version sur GitHub. Vercel la détecte et republie le site.

---

## 4. Relier le dépôt à Vercel (à faire une seule fois)

1. Allez sur <https://vercel.com> et connectez-vous avec **Continue with GitHub** (offre **Hobby**, gratuite).
2. Cliquez sur **Add New… → Project**.
3. Dans la liste, choisissez le dépôt **logiciel-archicad** → **Import**
   (s'il n'apparaît pas : **Adjust GitHub App Permissions** et autorisez ce dépôt).
4. Ne changez rien (Vercel lit `vercel.json`) et cliquez sur **Deploy**.
5. Au bout d'une minute, Vercel affiche l'adresse du site, du type `https://logiciel-archicad-xxxx.vercel.app`.

Ensuite, **chaque `git push` sur la branche `main` redéploie le site automatiquement.**

---

## 5. Utiliser la visionneuse 3D

- **Clic gauche + glisser** : tourner autour de la pièce
- **Molette** : zoomer / dézoomer
- **Clic droit + glisser** : déplacer la vue
- **Clic sur un mur, la porte, la fenêtre ou la dalle** : affiche ses propriétés à droite

---

## 6. En cas de problème

| Problème | Solution |
|---|---|
| `python: command not found` | Essayez `python3 generer_modele.py`. |
| `No module named 'ifcopenshell'` | Tapez `pip install -r requirements.txt`. |
| `vite: not found` ou `Cannot find module` | Tapez `npm install`. |
| La page affiche « Erreur : … » | Vérifiez que `public/modeles/piece.ifc` existe (relancez l'étape 2), puis faites un `git push`. |
| Le site en ligne n'a pas changé | Vérifiez que vous avez bien fait `git add .`, `git commit` et `git push`, puis attendez 1 à 2 minutes. |
