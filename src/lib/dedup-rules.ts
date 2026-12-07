/** Règles de détection des doublons (fonctions pures, testées dans tests/dedup.test.ts). */
import { distanceMeters, nameKey } from "./normalize";

/**
 * phone, email, gps : coordonnée commune ; name : même nom de ferme (mots vides ignorés) ;
 * similar_name : nom presque identique (faute de frappe) ; contact : un agriculteur de même nom et prénom.
 * Les deux derniers comptent surtout quand la source n'a ni téléphone, ni email, ni GPS (Triple Performance…).
 * Un nom identique ou proche ne compte pas quand la localisation le contredit (autre département, points éloignés) :
 * « La ferme du château » existe dans beaucoup de départements. Un point approximatif (commune, département,
 * point de la ferme) ne compte pas pour « gps » : deux fermes d'un même village auraient le même point.
 */
export type DuplicateReason = "phone" | "email" | "name" | "similar_name" | "contact" | "gps";

export type FarmFingerprint = {
  id: number;
  name: string;
  lat: number | null;
  lng: number | null;
  /** Département (code), s'il est connu */
  department?: string | null;
  /** Pays (code ISO) ; absent = France */
  country?: string | null;
  /** Point approximatif (centre de la commune, chef-lieu…) : ne sert pas à la comparaison GPS */
  approxPoint?: boolean;
  phones: string[];
  emails: string[];
  /** Agriculteurs (contacts) de la ferme */
  contacts?: { firstName: string | null; lastName: string }[];
};

/** Distance maximale (m) pour considérer deux points GPS comme identiques */
export const GPS_THRESHOLD_M = 150;

/** Au-delà de cette distance (m), deux fermes de même nom sont considérées comme distinctes */
export const NAME_MAX_DISTANCE_M = 30_000;

/** Précisions de localisation trop grossières pour comparer deux points */
export const APPROX_PRECISIONS = ["commune", "departement", "region", "pays", "ferme"] as const;
export const isApproxPrecision = (p: string | null | undefined) => (APPROX_PRECISIONS as readonly (string | null | undefined)[]).includes(p);

/** La localisation contredit-elle un rapprochement par le nom ? (pays ou départements différents, points précis éloignés) */
export function locationsDiffer(a: FarmFingerprint, b: FarmFingerprint): boolean {
  if ((a.country ?? "FR") !== (b.country ?? "FR")) return true;
  if (a.department && b.department && a.department !== b.department) return true;
  if (a.lat != null && a.lng != null && b.lat != null && b.lng != null && !a.approxPoint && !b.approxPoint) {
    return distanceMeters({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng }) > NAME_MAX_DISTANCE_M;
  }
  return false;
}

/** Distance d'édition (Levenshtein) entre deux chaînes */
export function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

/** Noms de ferme presque identiques (mots vides ôtés : EARL, GAEC, du…) : 1 caractère d'écart, 2 à partir de 10 */
export function similarNames(a: string, b: string): boolean {
  const ka = nameKey(a).replace(/ /g, "");
  const kb = nameKey(b).replace(/ /g, "");
  if (ka.length < 6 || kb.length < 6 || ka === kb) return false;
  return editDistance(ka, kb) <= (Math.max(ka.length, kb.length) >= 10 ? 2 : 1);
}

/** Clé d'un contact pour la comparaison : nom + prénom connus tous les deux (un nom seul est trop ambigu) */
export function contactKey(c: { firstName: string | null | undefined; lastName: string }): string | null {
  const first = nameKey(c.firstName);
  const last = nameKey(c.lastName);
  return first && last ? `${last}|${first}` : null;
}

/** Raisons pour lesquelles deux fermes semblent être des doublons (vide = pas doublon). */
export function duplicateReasons(a: FarmFingerprint, b: FarmFingerprint): DuplicateReason[] {
  const reasons: DuplicateReason[] = [];
  if (a.phones.some((p) => b.phones.includes(p))) reasons.push("phone");
  if (a.emails.some((e) => b.emails.includes(e))) reasons.push("email");
  const ka = nameKey(a.name);
  if (!locationsDiffer(a, b)) {
    if (ka && ka === nameKey(b.name)) reasons.push("name");
    else if (similarNames(a.name, b.name)) reasons.push("similar_name");
  }
  const contactsB = new Set((b.contacts ?? []).map(contactKey).filter(Boolean));
  if ((a.contacts ?? []).some((c) => contactsB.has(contactKey(c)))) reasons.push("contact");
  if (a.lat != null && a.lng != null && b.lat != null && b.lng != null && !a.approxPoint && !b.approxPoint) {
    if (distanceMeters({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng }) <= GPS_THRESHOLD_M) reasons.push("gps");
  }
  return reasons;
}

/** Regroupe les empreintes par clé pour ne comparer que les paires plausibles (évite le O(n²)). */
export function candidatePairs(prints: FarmFingerprint[]) {
  const buckets = new Map<string, number[]>();
  const add = (key: string, i: number) => {
    const list = buckets.get(key);
    // Une ferme peut tomber deux fois dans la même case (deux contacts homonymes) : pas de paire avec elle-même
    if (!list) buckets.set(key, [i]);
    else if (list.at(-1) !== i) list.push(i);
  };
  prints.forEach((p, i) => {
    p.phones.forEach((x) => add(`p:${x}`, i));
    p.emails.forEach((x) => add(`e:${x}`, i));
    const k = nameKey(p.name);
    if (k) add(`n:${k}`, i);
    for (const c of p.contacts ?? []) {
      const ck = contactKey(c);
      if (ck) add(`c:${ck}`, i);
    }
    // Grille d'environ 1 km : on compare aussi les cases voisines via le test de distance
    if (p.lat != null && p.lng != null && !p.approxPoint) add(`g:${p.lat.toFixed(2)}:${p.lng.toFixed(2)}`, i);
  });
  const seen = new Set<string>();
  const pairs: { a: FarmFingerprint; b: FarmFingerprint; reasons: DuplicateReason[] }[] = [];
  for (const idx of buckets.values()) {
    for (let i = 0; i < idx.length; i++) {
      for (let j = i + 1; j < idx.length; j++) {
        const [a, b] = [prints[idx[i]!]!, prints[idx[j]!]!].sort((x, y) => x.id - y.id) as [FarmFingerprint, FarmFingerprint];
        const key = `${a.id}-${b.id}`;
        if (a.id === b.id || seen.has(key)) continue;
        seen.add(key);
        const reasons = duplicateReasons(a, b);
        if (reasons.length) pairs.push({ a, b, reasons });
      }
    }
  }
  return pairs.sort((x, y) => y.reasons.length - x.reasons.length);
}
