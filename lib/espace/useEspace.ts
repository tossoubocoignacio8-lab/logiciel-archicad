"use client";
/**
 * useEspace.ts — le « magasin » des préférences d'affichage, partagé par
 * l'éditeur et la page « Personnaliser mon espace ».
 * Toute modification est appliquée tout de suite (variables CSS) et sauvegardée.
 */

import { useCallback, useSyncExternalStore } from "react";
import { appliquerEspace, chargerPreferences, preferencesParDefaut, PreferencesSchema, type Preferences } from "./themes";

let courant: Preferences | null = null;
const abonnes = new Set<() => void>();
const DEFAUT = preferencesParDefaut();

function lire(): Preferences {
  if (!courant) courant = chargerPreferences();
  return courant;
}

export function definirEspace(p: Preferences, sauver = true) {
  const r = PreferencesSchema.safeParse(p);
  courant = r.success ? r.data : p;
  appliquerEspace(courant, sauver);
  abonnes.forEach((f) => f());
}

function abonner(f: () => void) {
  abonnes.add(f);
  // Si une autre fenêtre modifie l'espace, on suit
  const surStockage = (e: StorageEvent) => {
    if (e.key && e.key.startsWith("ossature:espace")) {
      courant = chargerPreferences();
      appliquerEspace(courant, false);
      f();
    }
  };
  window.addEventListener("storage", surStockage);
  return () => {
    abonnes.delete(f);
    window.removeEventListener("storage", surStockage);
  };
}

/** Renvoie les préférences et une fonction pour les modifier (partiellement) */
export function useEspace(): [Preferences, (modif: Partial<Preferences> | ((p: Preferences) => Preferences)) => void] {
  const prefs = useSyncExternalStore(abonner, lire, () => DEFAUT);
  const modifier = useCallback((modif: Partial<Preferences> | ((p: Preferences) => Preferences)) => {
    const p = lire();
    definirEspace(typeof modif === "function" ? modif(p) : { ...p, ...modif });
  }, []);
  return [prefs, modifier];
}
