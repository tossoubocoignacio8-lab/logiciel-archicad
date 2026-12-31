// copier-pdf-worker.mjs — copie le « worker » de pdf.js dans public/ (lecture des PDF importés, V1.11).
// Lancé avant « next dev » et « next build » ; le fichier est aussi suivi par git (l'hébergeur peut lancer
// « next build » sans ce script) : il est simplement remis à jour quand pdfjs-dist change.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const source = require.resolve("pdfjs-dist/build/pdf.worker.min.mjs");
mkdirSync("public", { recursive: true });
copyFileSync(source, "public/pdf.worker.min.mjs");
console.log("pdf.js : worker copié dans public/pdf.worker.min.mjs");
