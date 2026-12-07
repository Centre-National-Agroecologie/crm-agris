/**
 * Géocodage. En France : Géoplateforme de l'IGN (ex-API Adresse / BAN), gratuite et sans clé :
 * https://geoservices.ign.fr/documentation/services/services-geoplateforme/geocodage
 * Ailleurs : Nominatim (OpenStreetMap), une requête par seconde au plus (règles d'usage du service public ;
 * `NOMINATIM_URL` pour une instance propre).
 *
 * Chaque résultat indique sa précision (adresse, rue, lieu-dit, commune) et s'il est fiable :
 * l'API renvoie toujours « quelque chose », même quand le lieu-dit cherché n'existe pas dans la base.
 */
import { communeInAddress, departmentSeat, locationQueries, pickLocation, type GeoPrecision, type LocationFields } from "./geo-rules";
import { departmentFromPostalCode } from "./normalize";
import { isFrance } from "./countries";

export type GeocodePrecision = "adresse" | "rue" | "lieu-dit" | "commune" | "region" | "pays";

export type GeocodeResult = {
  label: string;
  address: string;
  postalCode: string;
  city: string;
  inseeCode: string;
  department: string | null;
  /** Code pays ISO */
  country: string;
  /** Hors de France : région, province ou État */
  region?: string | null;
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

export async function geocode(query: string, limit = 5, opts: { municipalityOnly?: boolean; country?: string | null } = {}): Promise<GeocodeResult[]> {
  if (query.trim().length < 2) return [];
  if (!isFrance(opts.country)) return geocodeWorld(query, opts.country!, limit, opts.municipalityOnly ? "settlement" : undefined);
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
      country: "FR",
      lng: geometry.coordinates[0],
      lat: geometry.coordinates[1],
      score: p.score,
      precision: PRECISION[p.type] ?? "rue",
    };
    return { ...base, ...assessResult(query, base) };
  });
}

// ---------------------------------------------------------------------------
// Hors de France : Nominatim (OpenStreetMap)
// ---------------------------------------------------------------------------

const NOMINATIM = process.env.NOMINATIM_URL ?? "https://nominatim.openstreetmap.org";
const WORLD_PRECISION: Record<string, GeocodePrecision> = {
  house: "adresse",
  building: "adresse",
  farm: "lieu-dit",
  isolated_dwelling: "lieu-dit",
  hamlet: "lieu-dit",
  locality: "lieu-dit",
  neighbourhood: "lieu-dit",
  suburb: "lieu-dit",
  road: "rue",
  village: "commune",
  town: "commune",
  city: "commune",
  municipality: "commune",
  county: "region",
  district: "region",
  province: "region",
  state: "region",
  region: "region",
  state_district: "region",
  country: "pays",
};
const RANK: GeocodePrecision[] = ["adresse", "rue", "lieu-dit", "commune", "region", "pays"];

/** Une requête par seconde au plus vers le service public */
let nextSlot = 0;
async function throttle() {
  const wait = nextSlot - Date.now();
  nextSlot = Math.max(Date.now(), nextSlot) + 1100;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

type NominatimHit = { lat: string; lon: string; display_name: string; addresstype?: string; type?: string; importance?: number; address?: Record<string, string> };

/** featureType : settlement (communes), state (régions), country */
export async function geocodeWorld(query: string, country: string, limit = 5, featureType?: "settlement" | "state" | "country"): Promise<GeocodeResult[]> {
  const url = new URL("/search", NOMINATIM);
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("countrycodes", country.toLowerCase());
  url.searchParams.set("accept-language", "fr");
  if (featureType) url.searchParams.set("featureType", featureType);
  await throttle();
  const res = await fetch(url, { headers: { "user-agent": "crm-agris/1.0 (geocodage de fiches)" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Géocodage indisponible (${res.status})`);
  const hits = (await res.json()) as NominatimHit[];
  return hits.map((h, i) => {
    const a = h.address ?? {};
    const precision = WORLD_PRECISION[h.addresstype ?? h.type ?? ""] ?? "lieu-dit";
    const city = a.city ?? a.town ?? a.village ?? a.municipality ?? a.hamlet ?? "";
    // Nominatim ne donne pas de score : le premier résultat est le plus pertinent
    const score = Math.max(0, 1 - i * 0.1) * (h.importance != null ? 1 : 0.9);
    return {
      label: h.display_name,
      address: [a.house_number, a.road].filter(Boolean).join(" ") || (precision === "lieu-dit" ? (a.hamlet ?? a.locality ?? "") : ""),
      postalCode: a.postcode ?? "",
      city,
      inseeCode: "",
      department: null,
      country: country.toUpperCase(),
      region: a.state ?? a.province ?? a.region ?? a.county ?? null,
      lat: Number(h.lat),
      lng: Number(h.lon),
      score,
      precision,
      reliable: true,
      ...(RANK.indexOf(precision) >= RANK.indexOf("commune") ? { warning: "Point approximatif (centre de la commune, de la région ou du pays)" } : {}),
    };
  });
}

/**
 * Hors de France : adresse, puis commune, puis région, puis pays. Le point d'une recherche d'adresse n'est retenu
 * que s'il est au moins à l'échelle de la commune demandée (sinon Nominatim renvoie la région entière).
 */
async function locateWorld(loc: LocationFields, country: string): Promise<Located | null> {
  const clean = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim();
  const commune = [clean(loc.postalCode), clean(loc.city)].filter(Boolean).join(" ");
  const attempts: { q: string; type?: "settlement" | "state" | "country"; worst: GeocodePrecision }[] = [];
  if (clean(loc.address)) attempts.push({ q: [clean(loc.address), commune, clean(loc.region)].filter(Boolean).join(", "), worst: "commune" });
  if (clean(loc.city)) attempts.push({ q: [clean(loc.city), clean(loc.region)].filter(Boolean).join(", "), type: "settlement", worst: "commune" });
  // Région administrative (État, province) puis toute zone de ce nom (région naturelle, comté : « Alentejo »)
  if (clean(loc.region)) attempts.push({ q: clean(loc.region), type: "state", worst: "region" }, { q: clean(loc.region), worst: "region" });
  attempts.push({ q: countryQuery(country), type: "country", worst: "pays" });
  for (const a of attempts) {
    try {
      const r = (await geocodeWorld(a.q, country, 1, a.type))[0];
      if (r && RANK.indexOf(r.precision) <= RANK.indexOf(a.worst)) return { lat: r.lat, lng: r.lng, geoPrecision: r.precision, department: null };
    } catch (e) {
      console.warn(`Géocodage impossible (${a.q}) :`, (e as Error).message);
      return null;
    }
  }
  return null;
}

const countryQuery = (code: string) => new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;

// ---------------------------------------------------------------------------
// Localisation automatique des fiches (fermes, personnes)
// ---------------------------------------------------------------------------

export type Located = { lat: number; lng: number; geoPrecision: GeoPrecision; department: string | null };

/**
 * Point le plus précis possible à partir d'une adresse même partielle : adresse complète, puis commune,
 * puis chef-lieu du département. null si rien n'est connu. Ne lève pas d'erreur (géocodeur indisponible → repli).
 */
export async function locate(loc: LocationFields): Promise<Located | null> {
  if (!isFrance(loc.country)) return locateWorld(loc, loc.country!);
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
const LOCATION_KEYS = ["address", "postalCode", "city", "department", "country", "region"] as const;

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
