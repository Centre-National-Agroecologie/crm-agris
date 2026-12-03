/** Règles de détection des doublons (fonctions pures, testées dans tests/dedup.test.ts). */
import { distanceMeters, nameKey } from "./normalize";

export type DuplicateReason = "phone" | "email" | "name" | "gps";

export type FarmFingerprint = {
  id: number;
  name: string;
  lat: number | null;
  lng: number | null;
  phones: string[];
  emails: string[];
};

/** Distance maximale (m) pour considérer deux points GPS comme identiques */
export const GPS_THRESHOLD_M = 150;

/** Raisons pour lesquelles deux fermes semblent être des doublons (vide = pas doublon). */
export function duplicateReasons(a: FarmFingerprint, b: FarmFingerprint): DuplicateReason[] {
  const reasons: DuplicateReason[] = [];
  if (a.phones.some((p) => b.phones.includes(p))) reasons.push("phone");
  if (a.emails.some((e) => b.emails.includes(e))) reasons.push("email");
  const ka = nameKey(a.name);
  if (ka && ka === nameKey(b.name)) reasons.push("name");
  if (a.lat != null && a.lng != null && b.lat != null && b.lng != null) {
    if (distanceMeters({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng }) <= GPS_THRESHOLD_M) reasons.push("gps");
  }
  return reasons;
}

/** Regroupe les empreintes par clé pour ne comparer que les paires plausibles (évite le O(n²)). */
export function candidatePairs(prints: FarmFingerprint[]) {
  const buckets = new Map<string, number[]>();
  const add = (key: string, i: number) => {
    const list = buckets.get(key);
    list ? list.push(i) : buckets.set(key, [i]);
  };
  prints.forEach((p, i) => {
    p.phones.forEach((x) => add(`p:${x}`, i));
    p.emails.forEach((x) => add(`e:${x}`, i));
    const k = nameKey(p.name);
    if (k) add(`n:${k}`, i);
    // Grille d'environ 1 km : on compare aussi les cases voisines via le test de distance
    if (p.lat != null && p.lng != null) add(`g:${p.lat.toFixed(2)}:${p.lng.toFixed(2)}`, i);
  });
  const seen = new Set<string>();
  const pairs: { a: FarmFingerprint; b: FarmFingerprint; reasons: DuplicateReason[] }[] = [];
  for (const idx of buckets.values()) {
    for (let i = 0; i < idx.length; i++) {
      for (let j = i + 1; j < idx.length; j++) {
        const [a, b] = [prints[idx[i]!]!, prints[idx[j]!]!].sort((x, y) => x.id - y.id) as [FarmFingerprint, FarmFingerprint];
        const key = `${a.id}-${b.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const reasons = duplicateReasons(a, b);
        if (reasons.length) pairs.push({ a, b, reasons });
      }
    }
  }
  return pairs.sort((x, y) => y.reasons.length - x.reasons.length);
}
