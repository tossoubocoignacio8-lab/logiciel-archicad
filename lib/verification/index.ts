/**
 * verification/ — LE CONTRÔLE MINUTIEUX DES PLANS
 * Point d'entrée : verifierPlan (rapport), corrigerPlan (réparations en code).
 */
export * from "./verifier";
export { corrigerPlan, verifierEtCorriger, type ResultatCorrection } from "./corriger";
export { regleMeuble } from "./regles";
