/**
 * Règles de localisation automatique (fonctions pures, testées) : quelles recherches faire à partir d'une adresse
 * incomplète, quel résultat retenir, et repli sur le chef-lieu du département.
 *
 * Besoin métier : toute fiche ayant un début d'adresse doit avoir un point, même approximatif, pour pouvoir être
 * trouvée en filtrant par la carte. La précision est conservée (`geoPrecision`) et affichée sur la fiche ;
 * l'adresse exacte sera précisée en contactant la personne.
 */

/**
 * Précision d'un point calculé ; null en base = point saisi ou choisi explicitement.
 * « region », « pays » : hors de France, seule la région (province, État) ou le pays est connu.
 * « ferme » : personne sans localisation propre, placée au point de la ferme dont elle est contact (déduit, recalculé
 * quand la ferme bouge ou que le lien change).
 */
export const geoPrecisions = ["adresse", "rue", "lieu-dit", "commune", "departement", "region", "pays", "ferme"] as const;
export type GeoPrecision = (typeof geoPrecisions)[number];

/** Libellé affiché sur la fiche quand le point est approximatif (null : point précis) */
export function precisionWarning(p: GeoPrecision | null | undefined): string | null {
  switch (p) {
    case "rue":
      return "Localisation approximative : point placé sur la rue, pas sur la ferme";
    case "lieu-dit":
      return "Localisation approximative : point au lieu-dit";
    case "commune":
      return "Localisation approximative : point au centre de la commune";
    case "departement":
      return "Localisation très approximative : point au chef-lieu du département";
    case "region":
      return "Localisation très approximative : point au centre de la région";
    case "pays":
      return "Localisation très approximative : point au centre du pays";
    case "ferme":
      return "Pas d'adresse propre : point placé sur sa ferme";
    default:
      return null;
  }
}

/**
 * La personne prend-elle le point de sa ferme ? Oui si elle n'a pas de localisation propre (aucun point, ou seulement
 * le chef-lieu de son département) ou si son point vient déjà de sa ferme. Une adresse ou une commune propre l'emporte.
 */
export function inheritsFarmLocation(p: { lat: number | null; geoPrecision: GeoPrecision | null }): boolean {
  return p.lat == null || p.geoPrecision === "ferme" || p.geoPrecision === "departement" || p.geoPrecision === "region" || p.geoPrecision === "pays";
}

export type LocationFields = {
  address?: string | null;
  postalCode?: string | null;
  city?: string | null;
  department?: string | null;
  /** Code pays ISO ; absent = France */
  country?: string | null;
  /** Hors de France : région, province ou État */
  region?: string | null;
};
export type LocationQuery = { q: string; municipalityOnly: boolean };

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** « Lestaridec 29490 Guipavas » saisi d'un bloc : code postal et commune trouvés dans l'adresse */
export function communeInAddress(address: string | null | undefined): { postalCode: string; city: string } | null {
  const m = clean(address).match(/\b(\d{5})\b\s*(.*)$/);
  return m ? { postalCode: m[1]!, city: m[2]!.trim() } : null;
}

/** Recherches à essayer, de la plus précise à la plus large */
export function locationQueries(loc: LocationFields): LocationQuery[] {
  const address = clean(loc.address);
  const inAddress = !loc.postalCode && !loc.city ? communeInAddress(address) : null;
  const commune = [clean(loc.postalCode ?? inAddress?.postalCode), clean(loc.city ?? inAddress?.city)].filter(Boolean).join(" ");
  const out: LocationQuery[] = [];
  if (address) out.push({ q: inAddress ? address : [address, commune].filter(Boolean).join(" "), municipalityOnly: false });
  if (commune) out.push({ q: commune, municipalityOnly: true });
  return out.filter((x) => x.q.length >= 3);
}

/** Score minimal accepté quand le département du résultat confirme celui de la fiche */
export const MIN_SCORE_SAME_DEPARTMENT = 0.4;

/**
 * Choix du résultat : si le département de la fiche est connu, le résultat doit y être (« Damville » sans
 * département renverrait Damvillers, dans la Meuse). Recherche de commune dans le bon département : un score
 * modeste suffit (noms composés, communes nouvelles). Recherche d'adresse : résultat fiable exigé, sinon l'API
 * renvoie une rue quelconque de la commune.
 */
export function pickLocation<R extends { department: string | null; score: number; reliable: boolean }>(
  results: R[],
  department: string | null | undefined,
  municipalityOnly: boolean,
): R | null {
  const inDepartment = results.filter((r) => !department || r.department === department);
  if (municipalityOnly && department) return inDepartment.find((r) => r.score >= MIN_SCORE_SAME_DEPARTMENT) ?? null;
  return inDepartment.find((r) => r.reliable) ?? null;
}

/** Chef-lieu (préfecture) de chaque département : repli quand seule la zone est connue. [lat, lng] */
export const DEPARTMENT_SEATS: Record<string, [number, number]> = {
  "01": [46.205, 5.226], "02": [49.564, 3.62], "03": [46.566, 3.333], "04": [44.092, 6.236], "05": [44.559, 6.079],
  "06": [43.71, 7.262], "07": [44.735, 4.599], "08": [49.762, 4.726], "09": [42.965, 1.607], "10": [48.297, 4.074],
  "11": [43.213, 2.351], "12": [44.35, 2.575], "13": [43.296, 5.37], "14": [49.183, -0.371], "15": [44.926, 2.44],
  "16": [45.649, 0.156], "17": [46.16, -1.151], "18": [47.081, 2.399], "19": [45.267, 1.772], "2A": [41.919, 8.739],
  "2B": [42.697, 9.451], "21": [47.322, 5.041], "22": [48.514, -2.765], "23": [46.171, 1.871], "24": [45.184, 0.721],
  "25": [47.238, 6.024], "26": [44.933, 4.892], "27": [49.024, 1.151], "28": [48.446, 1.489], "29": [47.996, -4.102],
  "30": [43.837, 4.36], "31": [43.605, 1.444], "32": [43.646, 0.586], "33": [44.838, -0.579], "34": [43.611, 3.877],
  "35": [48.117, -1.678], "36": [46.811, 1.691], "37": [47.394, 0.685], "38": [45.188, 5.725], "39": [46.675, 5.555],
  "40": [43.894, -0.5], "41": [47.586, 1.335], "42": [45.44, 4.387], "43": [45.043, 3.885], "44": [47.218, -1.554],
  "45": [47.903, 1.909], "46": [44.448, 1.441], "47": [44.203, 0.616], "48": [44.518, 3.5], "49": [47.478, -0.563],
  "50": [49.116, -1.091], "51": [48.957, 4.363], "52": [48.111, 5.139], "53": [48.073, -0.77], "54": [48.692, 6.184],
  "55": [48.773, 5.16], "56": [47.658, -2.76], "57": [49.12, 6.176], "58": [46.99, 3.159], "59": [50.629, 3.057],
  "60": [49.43, 2.081], "61": [48.432, 0.092], "62": [50.291, 2.777], "63": [45.778, 3.087], "64": [43.295, -0.371],
  "65": [43.233, 0.078], "66": [42.699, 2.895], "67": [48.573, 7.752], "68": [48.079, 7.358], "69": [45.764, 4.836],
  "70": [47.622, 6.155], "71": [46.307, 4.828], "72": [48.006, 0.199], "73": [45.564, 5.918], "74": [45.899, 6.129],
  "75": [48.857, 2.352], "76": [49.443, 1.099], "77": [48.54, 2.66], "78": [48.804, 2.13], "79": [46.323, -0.459],
  "80": [49.894, 2.296], "81": [43.929, 2.148], "82": [44.018, 1.355], "83": [43.124, 5.928], "84": [43.949, 4.806],
  "85": [46.67, -1.426], "86": [46.58, 0.34], "87": [45.834, 1.262], "88": [48.173, 6.45], "89": [47.798, 3.567],
  "90": [47.64, 6.863], "91": [48.629, 2.441], "92": [48.892, 2.207], "93": [48.909, 2.44], "94": [48.79, 2.455],
  "95": [49.036, 2.076], "971": [15.998, -61.726], "972": [14.616, -61.059], "973": [4.922, -52.313], "974": [-20.882, 55.45],
  "976": [-12.781, 45.228],
};

export function departmentSeat(department: string | null | undefined): { lat: number; lng: number } | null {
  const p = department ? DEPARTMENT_SEATS[department] : undefined;
  return p ? { lat: p[0], lng: p[1] } : null;
}

/** France métropolitaine (Corse comprise) : zone affichée par défaut sur les cartes */
export const METROPOLITAN_FRANCE = { south: 41.3, west: -5.2, north: 51.1, east: 9.6 };

const inMetropolitanFrance = (p: { lat: number; lng: number }) =>
  p.lat >= METROPOLITAN_FRANCE.south && p.lat <= METROPOLITAN_FRANCE.north && p.lng >= METROPOLITAN_FRANCE.west && p.lng <= METROPOLITAN_FRANCE.east;

/**
 * Points sur lesquels cadrer une carte : ceux de France métropolitaine s'il y en a (la base est surtout française :
 * quelques fermes au Maroc ou au Québec ne doivent pas dézoomer la carte sur le monde entier), sinon tous
 * (résultats filtrés sur un autre pays, fiche d'une ferme étrangère).
 */
export function framingPoints<P extends { lat: number; lng: number }>(points: P[]): P[] {
  const france = points.filter(inMetropolitanFrance);
  return france.length ? france : points;
}
