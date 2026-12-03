/**
 * Fonctions de normalisation pures (sans accès base), utilisées pour la saisie,
 * la recherche et le dédoublonnage. Couvertes par tests/normalize.test.ts.
 */

/** Normalise un numéro de téléphone français en E.164 (+33612345678). Renvoie null si invalide. */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null;
  let digits = input.trim().replace(/[^\d+]/g, "");
  if (digits.startsWith("00")) digits = "+" + digits.slice(2);
  if (digits.startsWith("+")) {
    const rest = digits.slice(1).replace(/\D/g, "");
    return rest.length >= 8 && rest.length <= 15 ? "+" + rest : null;
  }
  if (/^0\d{9}$/.test(digits)) return "+33" + digits.slice(1);
  if (/^[1-9]\d{8}$/.test(digits)) return "+33" + digits; // 0 initial oublié
  return null;
}

/**
 * Variantes strictes pour les modifications de fiche : vide → null (on efface), valeur invalide → erreur
 * (plutôt que de perdre silencieusement une saisie mal tapée).
 */
export function strictPhone(input: string | null | undefined): string | null {
  if (!input?.trim()) return null;
  const phone = normalizePhone(input);
  if (!phone) throw new Error(`Téléphone invalide : « ${input} »`);
  return phone;
}
export function strictEmail(input: string | null | undefined): string | null {
  if (!input?.trim()) return null;
  const email = normalizeEmail(input);
  if (!email) throw new Error(`Email invalide : « ${input} »`);
  return email;
}

/** Affichage lisible d'un numéro E.164 français : 06 12 34 56 78 */
export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  if (e164.startsWith("+33") && e164.length === 12) {
    return ("0" + e164.slice(3)).replace(/(\d{2})(?=\d)/g, "$1 ");
  }
  return e164;
}

export function normalizeEmail(input: string | null | undefined): string | null {
  if (!input) return null;
  const email = input.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/** Clé de comparaison d'un nom : minuscules, sans accents, sans ponctuation ni mots vides. */
const STOP_WORDS = new Set(["la", "le", "les", "de", "du", "des", "d", "l", "earl", "gaec", "scea", "sarl", "sas", "ferme", "domaine"]);
export function nameKey(input: string | null | undefined): string {
  if (!input) return "";
  return input
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !STOP_WORDS.has(w))
    .join(" ");
}

/** Distance en mètres entre deux points GPS (formule de haversine). */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Département à partir d'un code postal (gère la Corse et l'outre-mer). */
export function departmentFromPostalCode(cp: string | null | undefined): string | null {
  if (!cp || !/^\d{5}$/.test(cp)) return null;
  if (cp.startsWith("97") || cp.startsWith("98")) return cp.slice(0, 3);
  if (cp.startsWith("20")) return Number(cp) < 20200 ? "2A" : "2B";
  return cp.slice(0, 2);
}

/** Remplace les chaînes vides (ou blanches) par null : « vider un champ » doit l'effacer, pas stocker "". */
export function emptyToNull<T extends Record<string, unknown>>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, typeof v === "string" && v.trim() === "" ? null : v])) as T;
}
