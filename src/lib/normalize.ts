/**
 * Fonctions de normalisation pures (sans accès base), utilisées pour la saisie,
 * la recherche et le dédoublonnage. Couvertes par tests/normalize.test.ts.
 */
import { CALLING_CODES, DEFAULT_COUNTRY, isFrance } from "./countries";

/**
 * Normalise un numéro de téléphone en E.164 (+33612345678). Un numéro sans « + » est lu dans le pays de la fiche
 * (France par défaut). Renvoie null si invalide.
 */
export function normalizePhone(input: string | null | undefined, country: string | null = DEFAULT_COUNTRY): string | null {
  if (!input) return null;
  let digits = input.trim().replace(/[^\d+]/g, "");
  if (digits.startsWith("00")) digits = "+" + digits.slice(2);
  if (digits.startsWith("+")) {
    const rest = digits.slice(1).replace(/\D/g, "");
    return rest.length >= 8 && rest.length <= 15 ? "+" + rest : null;
  }
  if (isFrance(country)) {
    if (/^0\d{9}$/.test(digits)) return "+33" + digits.slice(1);
    if (/^[1-9]\d{8}$/.test(digits)) return "+33" + digits; // 0 initial oublié
    return null;
  }
  const cc = CALLING_CODES[country!];
  if (!cc) return null; // pays sans règle connue : format international exigé
  const national = cc.trunk ? digits.replace(/^0/, "") : digits;
  const e164 = cc.code + national;
  return national.length >= 6 && e164.length <= 15 ? "+" + e164 : null;
}

/**
 * Variantes strictes pour les modifications de fiche : vide → null (on efface), valeur invalide → erreur
 * (plutôt que de perdre silencieusement une saisie mal tapée).
 */
export function strictPhone(input: string | null | undefined, country: string | null = DEFAULT_COUNTRY): string | null {
  if (!input?.trim()) return null;
  const phone = normalizePhone(input, country);
  if (!phone) throw new Error(isFrance(country) ? `Téléphone invalide : « ${input} »` : `Téléphone invalide : « ${input} » (format international attendu, ex. +32 …)`);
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
  // Autres pays : indicatif séparé, puis groupes de 2 ou 3 chiffres (« +32 471 23 45 67 »)
  const cc = Object.values(CALLING_CODES).find((c) => e164.startsWith("+" + c.code) && c.code !== "33");
  if (cc) return `+${cc.code} ${e164.slice(cc.code.length + 1).replace(/(\d{3})(?=\d{4,})|(\d{2})(?=\d)/g, "$1$2 ")}`;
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

/** Département à partir d'un code postal français (gère la Corse et l'outre-mer) ; null hors de France. */
export function departmentFromPostalCode(cp: string | null | undefined, country: string | null = DEFAULT_COUNTRY): string | null {
  if (!isFrance(country) || !cp || !/^\d{5}$/.test(cp)) return null;
  if (cp.startsWith("97") || cp.startsWith("98")) return cp.slice(0, 3);
  if (cp.startsWith("20")) return Number(cp) < 20200 ? "2A" : "2B";
  return cp.slice(0, 2);
}

/** Remplace les chaînes vides (ou blanches) par null : « vider un champ » doit l'effacer, pas stocker "". */
export function emptyToNull<T extends Record<string, unknown>>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, typeof v === "string" && v.trim() === "" ? null : v])) as T;
}

/** Repli d'un caractère pour la comparaison : minuscules, sans accents (comme la collation MySQL *_ai_ci) */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Extrait d'un texte autour de la première occurrence de `term` (casse et accents ignorés), pour montrer
 * pourquoi un résultat de recherche correspond. null si le terme est absent.
 */
export function excerptAround(text: string | null | undefined, term: string, radius = 60): string | null {
  const needle = fold(term.trim());
  if (!text || !needle) return null;
  // Texte replié caractère par caractère, avec l'index d'origine de chaque caractère replié
  let folded = "";
  const origin: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const f = fold(text[i]!);
    folded += f;
    for (let k = 0; k < f.length; k++) origin.push(i);
  }
  const at = folded.indexOf(needle);
  if (at < 0) return null;
  const start = origin[at]!;
  const end = origin[at + needle.length - 1]! + 1;
  let from = Math.max(0, start - radius);
  let to = Math.min(text.length, end + radius);
  // Coupe sur une limite de mot
  if (from > 0) from = text.indexOf(" ", from) + 1 || from;
  if (to < text.length) to = text.lastIndexOf(" ", to) > end ? text.lastIndexOf(" ", to) : to;
  const body = text.slice(from, to).replace(/\s+/g, " ").trim();
  return `${from > 0 ? "…" : ""}${body}${to < text.length ? "…" : ""}`;
}
