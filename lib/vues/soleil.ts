/**
 * soleil.ts — POSITION DU SOLEIL (formules simplifiées de la NOAA, précision ≈ 0,5°)
 * ====================================================================================
 * Sert à la vue 3D pour étudier les ombres et la protection solaire.
 * Par défaut : Porto-Novo (Bénin), 6,4969° N, 2,6289° E, heure locale UTC+1.
 *
 *   hauteur : angle au-dessus de l'horizon (degrés, négatif la nuit) ;
 *   azimut  : direction du soleil depuis le nord vrai, dans le sens des aiguilles d'une montre
 *             (0 = nord, 90 = est, 180 = sud, 270 = ouest).
 */

export const PORTO_NOVO = { nom: "Porto-Novo (Bénin)", latitude: 6.4969, longitude: 2.6289, fuseau: 1 };

const rad = Math.PI / 180;

export type PositionSoleil = { hauteur: number; azimut: number };

/** Position du soleil à un instant donné (date en temps universel), pour un lieu donné */
export function positionSoleil(o: { date: Date; latitude: number; longitude: number }): PositionSoleil {
  const jours = o.date.getTime() / 86_400_000 + 2440587.5 - 2451545.0; // jours depuis J2000
  const siecles = jours / 36525;
  // longitude moyenne, anomalie moyenne, excentricité
  const L0 = (280.46646 + siecles * (36000.76983 + siecles * 0.0003032)) % 360;
  const M = 357.52911 + siecles * (35999.05029 - 0.0001537 * siecles);
  const e = 0.016708634 - siecles * (0.000042037 + 0.0000001267 * siecles);
  const C = Math.sin(M * rad) * (1.914602 - siecles * (0.004817 + 0.000014 * siecles)) + Math.sin(2 * M * rad) * (0.019993 - 0.000101 * siecles) + Math.sin(3 * M * rad) * 0.000289;
  const longitudeVraie = L0 + C;
  const omega = 125.04 - 1934.136 * siecles;
  const lambda = longitudeVraie - 0.00569 - 0.00478 * Math.sin(omega * rad);
  const eps0 = 23 + (26 + (21.448 - siecles * (46.815 + siecles * (0.00059 - siecles * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * rad);
  const declinaison = Math.asin(Math.sin(eps * rad) * Math.sin(lambda * rad));
  // équation du temps (minutes)
  const y = Math.tan((eps / 2) * rad) ** 2;
  const eqTemps =
    4 / rad *
    (y * Math.sin(2 * L0 * rad) - 2 * e * Math.sin(M * rad) + 4 * e * y * Math.sin(M * rad) * Math.cos(2 * L0 * rad) - 0.5 * y * y * Math.sin(4 * L0 * rad) - 1.25 * e * e * Math.sin(2 * M * rad));
  const minutesUTC = o.date.getUTCHours() * 60 + o.date.getUTCMinutes() + o.date.getUTCSeconds() / 60;
  const tempsSolaire = (((minutesUTC + eqTemps + 4 * o.longitude) % 1440) + 1440) % 1440;
  const angleHoraire = tempsSolaire / 4 - 180; // degrés, 0 à midi solaire
  const lat = o.latitude * rad;
  const cosZenith = Math.sin(lat) * Math.sin(declinaison) + Math.cos(lat) * Math.cos(declinaison) * Math.cos(angleHoraire * rad);
  const zenith = Math.acos(Math.max(-1, Math.min(1, cosZenith)));
  const hauteur = 90 - zenith / rad;
  // azimut depuis le nord, sens horaire
  const az = Math.atan2(Math.sin(angleHoraire * rad), Math.cos(angleHoraire * rad) * Math.sin(lat) - Math.tan(declinaison) * Math.cos(lat));
  const azimut = ((az / rad + 180) % 360 + 360) % 360;
  return { hauteur, azimut };
}

/**
 * Date « locale » (jour + heure décimale, ex. 14.5 = 14 h 30) → instant UTC, avec le fuseau horaire en heures.
 * `jour` au format AAAA-MM-JJ.
 */
export function instantLocal(jour: string, heure: number, fuseau = PORTO_NOVO.fuseau): Date {
  const [a, m, j] = jour.split("-").map(Number);
  const minutes = Math.round((heure - fuseau) * 60);
  return new Date(Date.UTC(a || 2026, (m || 1) - 1, j || 1, 0, minutes));
}

/**
 * Direction VERS le soleil dans le repère du plan (x = est du plan, y = haut du plan, z = vertical).
 * `nord` : angle (degrés, sens horaire) entre le haut du plan et le nord vrai.
 */
export function directionSoleil(s: PositionSoleil, nord = 0): { x: number; y: number; z: number } {
  const a = (s.azimut + nord) * rad;
  const h = s.hauteur * rad;
  return { x: Math.sin(a) * Math.cos(h), y: Math.cos(a) * Math.cos(h), z: Math.sin(h) };
}
