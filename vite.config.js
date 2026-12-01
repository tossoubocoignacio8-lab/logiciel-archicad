// Configuration de Vite (l'outil qui construit la page web)
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    // web-ifc est une grosse bibliothèque : on relève la limite d'avertissement
    chunkSizeWarningLimit: 5000,
  },
});
