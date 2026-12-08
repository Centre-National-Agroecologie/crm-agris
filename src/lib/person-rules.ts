/** Règles d'identité des personnes (fonctions pures, testées dans tests/person-rules.test.ts). */
import { inheritsFarmLocation, type GeoPrecision } from "./geo-rules";
import { nameKey } from "./normalize";

type NamePart = { firstName?: string | null; lastName: string };

/** Prénoms compatibles : identiques, ou l'un est l'initiale de l'autre (« J. » / « Jean »), ou l'un est inconnu. */
export function sameFirstName(a?: string | null, b?: string | null): boolean {
  const ka = nameKey(a);
  const kb = nameKey(b);
  if (!ka || !kb) return true;
  if (ka === kb) return true;
  const [short, long] = ka.length <= kb.length ? [ka, kb] : [kb, ka];
  return short.length === 1 && long.startsWith(short);
}

/**
 * Deux fiches désignent-elles la même personne, sachant qu'elles partagent déjà un email ou un téléphone ?
 * Les associés d'un GAEC partagent souvent email et téléphone : on exige aussi le même nom ET un prénom compatible.
 */
export function isSamePerson(a: NamePart, b: NamePart): boolean {
  return nameKey(a.lastName) === nameKey(b.lastName) && sameFirstName(a.firstName, b.firstName);
}

type Contact = NamePart & { id: number; email?: string | null; phone?: string | null };

/**
 * Fusion de fermes : deux contacts réunis sur la même ferme sont-ils la même personne ? Même nom, prénom compatible
 * (un prénom absent d'un seul côté ne suffit pas : ce peut être un autre membre de la famille), et ni email ni
 * téléphone contradictoires.
 */
export function isSameContact(a: Contact, b: Contact): boolean {
  if (nameKey(a.lastName) !== nameKey(b.lastName)) return false;
  if (!nameKey(a.firstName) !== !nameKey(b.firstName) || !sameFirstName(a.firstName, b.firstName)) return false;
  const differ = (x?: string | null, y?: string | null) => !!x && !!y && x !== y;
  return !differ(a.email, b.email) && !differ(a.phone, b.phone);
}

/** Contacts en double dans une liste : paires [gardé, fusionné], la fiche la plus ancienne (plus petit id) est gardée */
export function duplicateContactPairs(contacts: Contact[]): [number, number][] {
  const sorted = [...contacts].sort((a, b) => a.id - b.id);
  const merged = new Set<number>();
  const pairs: [number, number][] = [];
  for (const [i, keep] of sorted.entries()) {
    if (merged.has(keep.id)) continue;
    for (const other of sorted.slice(i + 1)) {
      if (merged.has(other.id) || other.id === keep.id || !isSameContact(keep, other)) continue;
      merged.add(other.id);
      pairs.push([keep.id, other.id]);
    }
  }
  return pairs;
}

const LOCATION_FIELDS = ["address", "city", "postalCode", "department", "country", "region", "lat", "lng", "geoPrecision"] as const;
const empty = (v: unknown) => v == null || v === "";

/**
 * Valeurs à reporter sur la fiche gardée lors de la fusion de deux personnes : champs vides complétés par l'autre
 * fiche, notes et descriptions différentes mises bout à bout, rôles (agriculteur, conseiller) cumulés.
 * La localisation est reprise en bloc si la fiche gardée n'a pas de localisation propre.
 */
export function mergedPersonValues<T extends Record<string, unknown>>(keep: T, other: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const f of ["firstName", "phone", "email", "jobTitle", "reviewNote", "statusReason", "hubspotContactId"]) {
    if (empty(keep[f]) && !empty(other[f])) out[f] = other[f];
  }
  for (const f of ["description", "notes", "contactProcedure"]) {
    const [a, b] = [keep[f] as string | null, other[f] as string | null];
    if (!empty(b) && a?.trim() !== b?.trim()) out[f] = empty(a) ? b : `${a}\n\n${b}`;
  }
  for (const f of ["isFarmer", "isAdvisor"]) if (!keep[f] && other[f]) out[f] = true;
  if (other.status === "do_not_contact" && keep.status !== "do_not_contact") {
    // Une demande de ne plus être sollicité vaut pour la personne, quelle que soit la fiche où elle a été notée
    out.status = "do_not_contact";
    if (empty(keep.statusReason)) out.statusReason = other.statusReason;
  }
  const ownPlace = (p: T) =>
    !empty(p.address) || !empty(p.city) || !empty(p.postalCode) || !inheritsFarmLocation({ lat: (p.lat as number | null) ?? null, geoPrecision: (p.geoPrecision as GeoPrecision | null) ?? null });
  if (!ownPlace(keep) && ownPlace(other)) for (const f of LOCATION_FIELDS) out[f] = other[f];
  return out as Partial<T>;
}
