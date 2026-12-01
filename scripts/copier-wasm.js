// copier-wasm.js
// ---------------
// La bibliothèque web-ifc (qui lit les fichiers IFC dans le navigateur)
// a besoin d'un fichier "web-ifc.wasm" : c'est son moteur de calcul.
// Ce petit script copie ce fichier depuis node_modules vers public/wasm/
// pour que Vite (en local) et Vercel (en ligne) puissent le servir.
// Il est lancé automatiquement avant "npm run dev" et "npm run build".

import { copyFileSync, mkdirSync } from "node:fs";

const source = "node_modules/web-ifc/web-ifc.wasm";
const destination = "public/wasm/web-ifc.wasm";

mkdirSync("public/wasm", { recursive: true }); // crée le dossier si besoin
copyFileSync(source, destination);
console.log(`Fichier copié : ${source} -> ${destination}`);
