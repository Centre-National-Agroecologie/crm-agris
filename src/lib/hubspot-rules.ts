/**
 * HubSpot (règles pures, testées) : comparaison du prénom, du nom, de l'email, du téléphone et de l'adresse d'une
 * personne du CRM avec ceux d'un contact HubSpot, propriétés d'un contact à créer, et ordre des contacts proposés
 * (lié, même email, même nom).
 */
import { z } from "zod";
import { countryName, normalizeCountry } from "./countries";
import { normalizeEmail, normalizePhone } from "./normalize";

export type HubspotContact = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  mobilePhone: string | null;
  company: string | null;
  jobTitle: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  /** Pays en texte libre (« France ») */
  country: string | null;
  /** Code pays ISO (hs_country_region_code) */
  countryCode: string | null;
  /** Lien vers la fiche du CRM Agris, enregistré dans HubSpot */
  crmUrl: string | null;
};

/** Propriétés HubSpot comparées */
export const HUBSPOT_PROPERTIES = ["firstname", "lastname", "email", "phone", "mobilephone", "address", "zip", "city", "country"] as const;
export type HubspotProperty = (typeof HUBSPOT_PROPERTIES)[number];
/** Champs de la fiche comparés, et propriété HubSpot où les écrire (le pays s'écrit aussi en code : hs_country_region_code) */
export const HUBSPOT_FIELDS = {
  firstName: "firstname",
  lastName: "lastname",
  email: "email",
  phone: "phone",
  address: "address",
  postalCode: "zip",
  city: "city",
  country: "country",
} as const;
export type HubspotField = keyof typeof HUBSPOT_FIELDS;
export const HUBSPOT_FIELD_NAMES = Object.keys(HUBSPOT_FIELDS) as HubspotField[];

const hubspotField = z.enum(HUBSPOT_FIELD_NAMES as [HubspotField, ...HubspotField[]]);
/** Action demandée depuis la fiche (POST /api/persons/:id/hubspot) */
export const hubspotActionSchema = z.union([
  /** Création du contact HubSpot à partir de la fiche */
  z.object({ create: z.literal(true) }),
  /** Rapprochement choisi par l'utilisateur : reprise de valeurs HubSpot et/ou mise à jour du contact HubSpot */
  z.object({
    contactId: z.string().min(1),
    // partialRecord : avec Zod 4, z.record sur une énumération exige toutes les clés (« Invalid input » sinon)
    pull: z.partialRecord(hubspotField, z.enum(HUBSPOT_PROPERTIES)).optional(),
    push: z.array(hubspotField).optional(),
  }),
]);

type ComparedPerson = {
  firstName?: string | null;
  lastName?: string | null;
  email: string | null;
  phone: string | null;
  address?: string | null;
  postalCode?: string | null;
  city?: string | null;
  country?: string | null;
};

/**
 * État d'un champ : identique, à reprendre de HubSpot (rien dans le CRM), à compléter dans HubSpot (rien dans
 * HubSpot), différent des deux côtés, ou vide partout.
 */
export type FieldStatus = "same" | "hubspot_only" | "crm_only" | "different" | "empty";

export type FieldComparison = {
  status: FieldStatus;
  crm: string | null;
  /** Valeurs HubSpot (normalisées) : une pour le nom ou l'email, téléphone fixe et mobile pour le téléphone */
  hubspot: { property: HubspotProperty; value: string; raw: string }[];
};

function compare(crm: string | null, hubspot: FieldComparison["hubspot"]): FieldComparison {
  const status: FieldStatus = !crm
    ? hubspot.length
      ? "hubspot_only"
      : "empty"
    : !hubspot.length
      ? "crm_only"
      : hubspot.some((h) => h.value === crm)
        ? "same"
        : "different";
  return { status, crm, hubspot };
}

/**
 * Nom (espaces superflus ignorés, mais pas la casse ni les accents : une faute de saisie doit pouvoir être corrigée
 * d'un côté ou de l'autre)
 */
const cleanName = (s: string | null | undefined) => s?.replace(/\s+/g, " ").trim() || null;

/** Code postal : espaces ignorés */
const cleanZip = (s: string | null | undefined) => s?.replace(/\s+/g, "").toUpperCase() || null;
/** Pays d'un contact HubSpot : code ISO, lu dans hs_country_region_code ou dans le nom du pays */
export const contactCountry = (c: Pick<HubspotContact, "country" | "countryCode">) => normalizeCountry(c.countryCode) ?? normalizeCountry(c.country);

/**
 * Prénom, nom, email, téléphone et adresse (rue, code postal, commune, pays) de la personne face au contact HubSpot
 * (téléphones lus dans le pays de la fiche). Le pays est comparé en code ISO.
 */
export function compareWithHubspot(person: ComparedPerson, contact: HubspotContact): Record<HubspotField, FieldComparison> {
  const country = person.country ?? undefined;
  const email = normalizeEmail(contact.email);
  const phones = (
    [
      ["phone", contact.phone],
      ["mobilephone", contact.mobilePhone],
    ] as const
  )
    .map(([property, raw]) => ({ property, raw: raw?.trim() ?? "", value: normalizePhone(raw, country) ?? "" }))
    .filter((p) => p.value);
  // Même numéro en fixe et en mobile : une seule proposition
  const uniquePhones = phones.filter((p, i) => phones.findIndex((q) => q.value === p.value) === i);
  const text = (property: HubspotProperty, raw: string | null, clean = cleanName) => {
    const value = clean(raw);
    return value ? [{ property, value, raw: raw!.trim() }] : [];
  };
  const hubspotCountry = contactCountry(contact);
  return {
    firstName: compare(cleanName(person.firstName), text("firstname", contact.firstName)),
    lastName: compare(cleanName(person.lastName), text("lastname", contact.lastName)),
    email: compare(normalizeEmail(person.email), email ? [{ property: "email" as const, value: email, raw: contact.email!.trim() }] : []),
    phone: compare(normalizePhone(person.phone, country), uniquePhones),
    address: compare(cleanName(person.address), text("address", contact.address)),
    postalCode: compare(cleanZip(person.postalCode), text("zip", contact.postalCode, cleanZip)),
    city: compare(cleanName(person.city), text("city", contact.city)),
    // Pays : le CRM en a toujours un (France par défaut) ; à compléter dans HubSpot seulement avec une adresse connue
    country:
      hubspotCountry || person.address || person.postalCode || person.city
        ? compare(person.country ?? null, hubspotCountry ? [{ property: "country", value: hubspotCountry, raw: contact.country?.trim() || hubspotCountry }] : [])
        : { status: "empty", crm: person.country ?? null, hubspot: [] },
  };
}

/** Valeur d'un contact HubSpot à reprendre dans la fiche (pays : code ISO) */
export function hubspotValue(contact: HubspotContact, property: HubspotProperty): string | null {
  const raw: Record<HubspotProperty, string | null> = {
    firstname: contact.firstName,
    lastname: contact.lastName,
    email: contact.email,
    phone: contact.phone,
    mobilephone: contact.mobilePhone,
    address: contact.address,
    zip: contact.postalCode,
    city: contact.city,
    country: contactCountry(contact),
  };
  return raw[property]?.replace(/\s+/g, " ").trim() || null;
}

const ADDRESS_FIELDS = ["address", "postalCode", "city", "country"] as const;
export const isAddressField = (f: string) => (ADDRESS_FIELDS as readonly string[]).includes(f);

/**
 * Valeurs à reprendre de HubSpot. L'adresse se reprend d'un bloc (rue, code postal, commune, pays), pour ne pas
 * mêler deux adresses : si la commune change, la rue et le code postal absents de HubSpot sont effacés (chaîne vide).
 * Le reste : valeur de la propriété HubSpot choisie (fixe ou mobile pour le téléphone).
 */
export function pullValues(
  person: { city?: string | null },
  contact: HubspotContact,
  pull: Partial<Record<HubspotField, HubspotProperty>>,
): Partial<Record<HubspotField, string>> {
  const out: Partial<Record<HubspotField, string>> = {};
  for (const [field, prop] of Object.entries(pull) as [HubspotField, HubspotProperty][]) {
    if (isAddressField(field)) continue;
    const v = hubspotValue(contact, prop);
    if (v) out[field] = v;
  }
  if (Object.keys(pull).some(isAddressField)) {
    const city = hubspotValue(contact, "city");
    const cityChanges = Boolean(city) && city !== cleanName(person.city);
    for (const field of ADDRESS_FIELDS) {
      const v = hubspotValue(contact, HUBSPOT_FIELDS[field]);
      if (v) out[field] = v;
      else if (cityChanges && field !== "country") out[field] = "";
    }
  }
  return out;
}

/** Propriétés HubSpot à écrire pour un champ de la fiche (le pays en nom français et en code) */
export function hubspotProperties(field: HubspotField, value: string): Record<string, string> {
  if (field === "country") return { country: countryName(value), hs_country_region_code: value };
  return { [HUBSPOT_FIELDS[field]]: value };
}

/** Propriétés d'un nouveau contact HubSpot créé à partir de la fiche (champs vides omis) */
export function newContactProperties(person: ComparedPerson): Record<string, string> {
  const out: Record<string, string> = {};
  for (const field of HUBSPOT_FIELD_NAMES) {
    const value = person[field]?.trim();
    // Pays (France par défaut) écrit seulement avec une adresse connue
    if (field === "country" && !(person.address || person.postalCode || person.city)) continue;
    if (value) Object.assign(out, hubspotProperties(field, value));
  }
  return out;
}

/** Mots d'un nom, sans casse ni accents (« Jean-Marie LE GALL » → jean, marie, le, gall) */
const nameTokens = (s: string | null | undefined) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
/** Tous les mots de `part` figurent dans le nom complet du contact (prénom et nom, quel que soit le champ) */
const includedIn = (part: string | null | undefined, c: HubspotContact) => {
  const words = nameTokens(part);
  const all = new Set([...nameTokens(c.firstName), ...nameTokens(c.lastName)]);
  return words.length > 0 && words.every((w) => all.has(w));
};

/** Contacts dans l'ordre de pertinence : contact déjà lié, même email, même prénom et nom, puis le reste */
export function rankContacts(
  person: { firstName: string | null; lastName: string; email: string | null; hubspotContactId: string | null },
  contacts: HubspotContact[],
): HubspotContact[] {
  const email = normalizeEmail(person.email);
  const score = (c: HubspotContact) =>
    (c.id === person.hubspotContactId ? 8 : 0) +
    (email && normalizeEmail(c.email) === email ? 4 : 0) +
    (includedIn(person.lastName, c) ? 2 : 0) +
    (includedIn(person.firstName, c) ? 1 : 0);
  return contacts
    .filter((c, i) => contacts.findIndex((d) => d.id === c.id) === i)
    .map((c) => ({ c, s: score(c) }))
    .sort((a, b) => b.s - a.s)
    .map(({ c }) => c);
}
