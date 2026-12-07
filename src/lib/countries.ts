/**
 * Pays (fonctions pures, testées) : le CRM fonctionne partout, la France reste le cas par défaut.
 * Pays stocké en code ISO 3166-1 alpha-2 (« FR », « BE »…). Le département n'a de sens qu'en France ; ailleurs,
 * la région, province ou État est un texte libre (`region`).
 */

export const DEFAULT_COUNTRY = "FR";

/** Codes ISO 3166-1 alpha-2 officiels */
export const COUNTRY_CODES = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
  "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
  "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO " +
  "JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR " +
  "MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO " +
  "RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV " +
  "TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
).split(" ");
const CODES = new Set(COUNTRY_CODES);

const names = new Intl.DisplayNames(["fr"], { type: "region" });
const namesEn = new Intl.DisplayNames(["en"], { type: "region" });

/** Nom français du pays (« Belgique ») ; le code tel quel s'il est inconnu */
export function countryName(code: string | null | undefined): string {
  if (!code) return "";
  try {
    return names.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .trim();

/** Nom (français ou anglais, sans accents) → code, plus quelques variantes courantes */
const BY_NAME = new Map<string, string>([
  ...COUNTRY_CODES.flatMap((c) => [
    [fold(countryName(c)), c] as [string, string],
    [fold(namesEn.of(c) ?? c), c] as [string, string],
  ]),
  ["angleterre", "GB"],
  ["ecosse", "GB"],
  ["pays de galles", "GB"],
  ["grande bretagne", "GB"],
  ["uk", "GB"],
  ["usa", "US"],
  ["etats unis d amerique", "US"],
  ["hollande", "NL"],
  ["suisse romande", "CH"],
  ["wallonie", "BE"],
  ["flandre", "BE"],
  ["quebec", "CA"],
]);

/** Code pays à partir d'un code ou d'un nom (« be », « Belgique », « Belgium ») ; null si non reconnu */
export function normalizeCountry(input: string | null | undefined): string | null {
  const s = input?.trim();
  if (!s) return null;
  if (/^[a-z]{2}$/i.test(s) && CODES.has(s.toUpperCase())) return s.toUpperCase();
  return BY_NAME.get(fold(s)) ?? null;
}

export const isFrance = (country: string | null | undefined) => !country || country === DEFAULT_COUNTRY;

/** Lieu affiché dans les listes : « Guipavas (29) » en France, « Bastogne, Belgique » ailleurs */
export function placeLabel(p: { city?: string | null; department?: string | null; region?: string | null; country?: string | null }): string {
  if (isFrance(p.country)) return [p.city, p.department && `(${p.department})`].filter(Boolean).join(" ");
  return [p.city || p.region, countryName(p.country)].filter(Boolean).join(", ");
}

/**
 * Indicatif téléphonique et préfixe national (0) des pays les plus probables, pour les numéros saisis sans « + ».
 * Ailleurs, le numéro doit être saisi au format international (+…).
 */
export const CALLING_CODES: Record<string, { code: string; trunk: boolean }> = {
  FR: { code: "33", trunk: true },
  BE: { code: "32", trunk: true },
  CH: { code: "41", trunk: true },
  LU: { code: "352", trunk: false },
  MC: { code: "377", trunk: false },
  DE: { code: "49", trunk: true },
  ES: { code: "34", trunk: false },
  IT: { code: "39", trunk: false },
  PT: { code: "351", trunk: false },
  NL: { code: "31", trunk: true },
  GB: { code: "44", trunk: true },
  IE: { code: "353", trunk: true },
  AT: { code: "43", trunk: true },
  CA: { code: "1", trunk: false },
  US: { code: "1", trunk: false },
  MA: { code: "212", trunk: true },
  DZ: { code: "213", trunk: true },
  TN: { code: "216", trunk: false },
  SN: { code: "221", trunk: false },
  CI: { code: "225", trunk: false },
  BF: { code: "226", trunk: false },
  ML: { code: "223", trunk: false },
  BJ: { code: "229", trunk: false },
  TG: { code: "228", trunk: false },
  CM: { code: "237", trunk: false },
  MG: { code: "261", trunk: false },
  BR: { code: "55", trunk: true },
};
