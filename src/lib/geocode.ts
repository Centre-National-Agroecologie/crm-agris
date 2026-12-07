/**
 * Géocodage d'adresses françaises via la Géoplateforme de l'IGN (ex-API Adresse / BAN),
 * gratuite et sans clé : https://geoservices.ign.fr/documentation/services/services-geoplateforme/geocodage
 *
 * Chaque résultat indique sa précision (adresse, rue, lieu-dit, commune) et s'il est fiable :
 * l'API renvoie toujours « quelque chose », même quand le lieu-dit cherché n'existe pas dans la base.
 */
import { communeInAddress, departmentSeat, locationQueries, pickLocation, type GeoPrecision, type LocationFields } from "./geo-rules";
import { departmentFromPostalCode } from "./normalize";

export type GeocodePrecision = "adresse" | "rue" | "lieu-dit" | "commune";

export type GeocodeResult = {
  label: string;
  address: string;
  postalCode: string;
  city: string;
  inseeCode: string;
  department: string | null;
  lat: number;
  lng: number;
  score: number;
  precision: GeocodePrecision;
  /** false : correspondance douteuse, ne pas utiliser le point sans vérification */
  reliable: boolean;
  warning?: string;
};

const ENDPOINT = "https://data.geopf.fr/geocodage/search";
const PRECISION: Record<string, GeocodePrecision> = { housenumber: "adresse", street: "rue", locality: "lieu-dit", municipality: "commune" };
/** En dessous de ce score, l'API a probablement rattaché la requête à autre chose (autre rue, centre-ville…) */
export const MIN_RELIABLE_SCORE = 0.6;

/** Évalue la fiabilité d'un résultat par rapport à la requête (fonction pure, testée). */
export function assessResult(query: string, r: { score: number; postalCode: string; precision: GeocodePrecision }): { reliable: boolean; warning?: string } {
  const queryPostcode = query.match(/\b(\d{5})\b/)?.[1];
  if (queryPostcode && r.postalCode && queryPostcode !== r.postalCode) {
    return { reliable: false, warning: `Code postal différent de la requête (${queryPostcode} → ${r.postalCode})` };
  }
  if (r.score < MIN_RELIABLE_SCORE) {
    return { reliable: false, warning: `Correspondance faible (score ${r.score.toFixed(2)}) : le lieu cherché n'a probablement pas été trouvé` };
  }
  if (r.precision === "commune") {
    return { reliable: true, warning: "Point au centre de la commune : à signaler comme approximatif" };
  }
  return { reliable: true };
}

export async function geocode(query: string, limit = 5, opts: { municipalityOnly?: boolean } = {}): Promise<GeocodeResult[]> {
  if (query.trim().length < 3) return [];
  const url = new URL(ENDPOINT);
  url.searchParams.set("q", query);
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("index", "address");
  if (opts.municipalityOnly) url.searchParams.set("type", "municipality");
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Géocodage indisponible (${res.status})`);
  const json = (await res.json()) as {
    features: { geometry: { coordinates: [number, number] }; properties: Record<string, any> }[];
  };
  return json.features.map(({ geometry, properties: p }) => {
    const base = {
      label: p.label,
      address: p.name,
      postalCode: p.postcode,
      city: p.city,
      inseeCode: p.citycode,
      department: departmentFromPostalCode(p.postcode),
      lng: geometry.coordinates[0],
      lat: geometry.coordinates[1],
      score: p.score,
      precision: PRECISION[p.type] ?? "rue",
    };
    return { ...base, ...assessResult(query, base) };
  });
}

// ---------------------------------------------------------------------------
// Localisation automatique des fiches (fermes, personnes)
// ---------------------------------------------------------------------------

export type Located = { lat: number; lng: number; geoPrecision: GeoPrecision; department: string | null };

/**
 * Point le plus précis possible à partir d'une adresse même partielle : adresse complète, puis commune,
 * puis chef-lieu du département. null si rien n'est connu. Ne lève pas d'erreur (géocodeur indisponible → repli).
 */
export async function locate(loc: LocationFields): Promise<Located | null> {
  const department = loc.department || departmentFromPostalCode(loc.postalCode ?? communeInAddress(loc.address)?.postalCode) || null;
  for (const { q, municipalityOnly } of locationQueries(loc)) {
    try {
      const r = pickLocation(await geocode(q, 5, { municipalityOnly }), department, municipalityOnly);
      if (r) return { lat: r.lat, lng: r.lng, geoPrecision: r.precision, department: r.department };
    } catch (e) {
      console.warn(`Géocodage impossible (${q}) :`, (e as Error).message);
      break;
    }
  }
  const seat = departmentSeat(department);
  return seat ? { ...seat, geoPrecision: "departement", department } : null;
}

type LocatedRow = LocationFields & { lat?: number | null; lng?: number | null; geoPrecision?: GeoPrecision | null };
const LOCATION_KEYS = ["address", "postalCode", "city", "department"] as const;

/**
 * Champs de localisation à ajouter à une création (`before` null) ou une mise à jour (`values` = champs écrits) :
 * - point fourni explicitement → gardé, avec sa précision si elle est donnée (sinon considéré précis) ;
 * - pas de point, ou adresse modifiée alors que le point avait été calculé → point recalculé ;
 * - département rempli à partir du résultat s'il manquait.
 */
export async function completeLocation(before: LocatedRow | null, values: LocatedRow): Promise<LocatedRow> {
  if (values.lat != null && values.lng != null) return { geoPrecision: values.geoPrecision ?? null };
  const defined = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined));
  const merged: LocatedRow = { ...before, ...defined };
  const addressChanged = before != null && LOCATION_KEYS.some((k) => values[k] !== undefined && (values[k] || null) !== (before[k] || null));
  const missing = merged.lat == null || merged.lng == null;
  const computedBefore = before?.lat != null && before.geoPrecision != null;
  if (!missing && !(addressChanged && computedBefore)) return {};
  const found = await locate(merged);
  if (!found) return missing ? {} : { lat: null, lng: null, geoPrecision: null };
  return {
    lat: found.lat,
    lng: found.lng,
    geoPrecision: found.geoPrecision,
    ...(!merged.department && found.department ? { department: found.department } : {}),
  };
}
