/**
 * Géocodage d'adresses françaises via la Géoplateforme de l'IGN (ex-API Adresse / BAN),
 * gratuite et sans clé : https://geoservices.ign.fr/documentation/services/services-geoplateforme/geocodage
 */
import { departmentFromPostalCode } from "./normalize";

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
};

const ENDPOINT = "https://data.geopf.fr/geocodage/search";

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
  return json.features.map(({ geometry, properties: p }) => ({
    label: p.label,
    address: p.name,
    postalCode: p.postcode,
    city: p.city,
    inseeCode: p.citycode,
    department: departmentFromPostalCode(p.postcode),
    lng: geometry.coordinates[0],
    lat: geometry.coordinates[1],
    score: p.score,
  }));
}
