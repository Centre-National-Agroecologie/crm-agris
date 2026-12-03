/**
 * Géocodage d'adresses françaises via la Géoplateforme de l'IGN (ex-API Adresse / BAN),
 * gratuite et sans clé : https://geoservices.ign.fr/documentation/services/services-geoplateforme/geocodage
 *
 * Chaque résultat indique sa précision (adresse, rue, lieu-dit, commune) et s'il est fiable :
 * l'API renvoie toujours « quelque chose », même quand le lieu-dit cherché n'existe pas dans la base.
 */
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

export async function geocode(query: string, limit = 5): Promise<GeocodeResult[]> {
  if (query.trim().length < 3) return [];
  const url = new URL(ENDPOINT);
  url.searchParams.set("q", query);
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("index", "address");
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
