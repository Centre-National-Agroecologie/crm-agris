/**
 * HubSpot : rapprochement manuel, depuis la fiche d'une personne, avec les contacts HubSpot (recherche par nom et
 * prénom, ou par email). L'utilisateur reprend le nom, l'email, le téléphone ou l'adresse de HubSpot dans le CRM,
 * complète HubSpot avec ceux du CRM, ou crée le contact HubSpot à partir de la fiche. Le CRM garde l'identifiant du contact HubSpot (lien vers sa fiche) ; le contact HubSpot
 * reçoit le lien vers la fiche du CRM seulement si la propriété `crm_agris_url` existe.
 * Rien n'est fait automatiquement (ni à l'import, ni depuis le MCP). Jeton : HUBSPOT_TOKEN (clé de service ou
 * application privée, scopes crm.objects.contacts.read/write).
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { persons } from "@/db/schema";
import { recordEvent } from "./history";
import {
  compareWithHubspot,
  HUBSPOT_FIELDS,
  hubspotProperties,
  hubspotValue,
  newContactProperties,
  pullValues,
  rankContacts,
  type HubspotContact,
  type HubspotField,
  type HubspotProperty,
} from "./hubspot-rules";
import { countryName } from "./countries";
import { updatePerson } from "./persons";

const API = "https://api.hubapi.com";
/** Propriété de contact HubSpot contenant l'URL de la fiche du CRM Agris */
export const CRM_URL_PROPERTY = "crm_agris_url";
const PROPERTIES = [
  "firstname", "lastname", "email", "phone", "mobilephone", "company", "jobtitle",
  "address", "zip", "city", "country", "hs_country_region_code", CRM_URL_PROPERTY,
];
const MAX_CANDIDATES = 5;

export const hubspotConfigured = () => Boolean(process.env.HUBSPOT_TOKEN);

class HubspotError extends Error {}

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; data: T }> {
  const token = process.env.HUBSPOT_TOKEN;
  if (!token) throw new HubspotError("HubSpot n'est pas configuré (HUBSPOT_TOKEN)");
  let res: Response;
  // Limite de débit de HubSpot (recherche : quelques requêtes par seconde) : deux nouvelles tentatives
  for (let attempt = 0; ; attempt++) {
    res = await fetch(`${API}${path}`, {
      method: init.method ?? "GET",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status !== 429 || attempt >= 2) break;
    await Bun.sleep(1000 * (attempt + 1));
  }
  const data = (res.status === 204 ? {} : await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

/** Message lisible d'une erreur HubSpot (email déjà utilisé par un autre contact, droits manquants…) */
function errorMessage(status: number, data: { message?: string; category?: string }) {
  if (status === 409) return "HubSpot : un autre contact a déjà cet email";
  if (status === 403) return `HubSpot : droit manquant sur la clé (${data.message ?? data.category ?? "403"})`;
  return `HubSpot : ${data.message ?? data.category ?? `erreur ${status}`}`;
}

type RawContact = { id: string; properties: Record<string, string | null> };
const toContact = (r: RawContact): HubspotContact => ({
  id: r.id,
  firstName: r.properties.firstname || null,
  lastName: r.properties.lastname || null,
  email: r.properties.email || null,
  phone: r.properties.phone || null,
  mobilePhone: r.properties.mobilephone || null,
  company: r.properties.company || null,
  jobTitle: r.properties.jobtitle || null,
  address: r.properties.address || null,
  postalCode: r.properties.zip || null,
  city: r.properties.city || null,
  country: r.properties.country || null,
  countryCode: r.properties.hs_country_region_code || null,
  crmUrl: r.properties[CRM_URL_PROPERTY] || null,
});

let portal: { hubId: number; uiDomain: string } | null = null;
/** Compte HubSpot (pour les liens vers les fiches) : identifiant et domaine de l'interface (app ou app-eu1) */
async function portalInfo() {
  if (portal) return portal;
  const { status, data } = await call<{ portalId?: number; uiDomain?: string }>("/account-info/v3/details");
  if (status === 200 && data.portalId) portal = { hubId: data.portalId, uiDomain: data.uiDomain ?? "app.hubspot.com" };
  else {
    const info = await call<{ hubId?: number }>("/oauth/v2/private-apps/get/access-token-info", { method: "POST", body: { tokenKey: process.env.HUBSPOT_TOKEN } });
    portal = { hubId: info.data.hubId ?? 0, uiDomain: "app.hubspot.com" };
  }
  return portal;
}
const contactUrl = (p: { hubId: number; uiDomain: string }, id: string) => `https://${p.uiDomain}/contacts/${p.hubId}/record/0-1/${id}`;
export const crmPersonUrl = (personId: number) => `${process.env.APP_URL ?? ""}/personnes/${personId}`;

async function getContact(id: string): Promise<HubspotContact | null> {
  const { status, data } = await call<RawContact & { message?: string }>(`/crm/v3/objects/contacts/${encodeURIComponent(id)}?properties=${PROPERTIES.join(",")}`);
  if (status === 404) return null;
  if (status !== 200) throw new HubspotError(errorMessage(status, data));
  return toContact(data);
}

/**
 * Contacts HubSpot de même prénom et nom, ou de même email. Recherche par mots (CONTAINS_TOKEN : casse et accents
 * ignorés), pour retrouver aussi les fiches saisies autrement : nom complet dans le champ nom (« Guillaume BOUCHARD »),
 * prénom et nom inversés. Le tri final (rankContacts) écarte l'ordre de HubSpot.
 */
async function searchContacts(p: { firstName: string | null; lastName: string; email: string | null }): Promise<HubspotContact[]> {
  const token = (propertyName: string, value: string) => ({ propertyName, operator: "CONTAINS_TOKEN", value: value.trim() });
  const first = p.firstName?.trim();
  const groups = [
    // Prénom et nom à leur place (ou nom seul si la fiche n'a pas de prénom)
    { filters: [token("lastname", p.lastName), ...(first ? [token("firstname", first)] : [])] },
    ...(first
      ? [
          // Nom complet dans le champ nom
          { filters: [token("lastname", p.lastName), token("lastname", first)] },
          // Prénom et nom inversés
          { filters: [token("firstname", p.lastName), token("lastname", first)] },
        ]
      : []),
    ...(p.email ? [{ filters: [{ propertyName: "email", operator: "EQ", value: p.email }] }] : []),
  ];
  const { status, data } = await call<{ results?: RawContact[]; message?: string }>("/crm/v3/objects/contacts/search", {
    method: "POST",
    body: { filterGroups: groups, properties: PROPERTIES, limit: 20 },
  });
  if (status !== 200) throw new HubspotError(errorMessage(status, data));
  return (data.results ?? []).map(toContact);
}

async function loadPerson(personId: number) {
  const [person] = await db.select().from(persons).where(eq(persons.id, personId));
  if (!person) throw new HubspotError(`Personne #${personId} introuvable`);
  return person;
}

/** Contacts HubSpot proposés pour une personne, avec la comparaison de l'email et du téléphone */
export async function hubspotMatches(personId: number) {
  if (!hubspotConfigured()) return { configured: false as const, contacts: [] };
  const person = await loadPerson(personId);
  const linked = person.hubspotContactId ? await getContact(person.hubspotContactId) : null;
  const found = await searchContacts(person);
  const contacts = rankContacts(person, [...(linked ? [linked] : []), ...found]).slice(0, MAX_CANDIDATES);
  const p = await portalInfo();
  return {
    configured: true as const,
    /** Contact lié mais supprimé de HubSpot depuis */
    linkedMissing: Boolean(person.hubspotContactId && !linked),
    contacts: contacts.map((c) => ({
      ...c,
      url: contactUrl(p, c.id),
      linked: c.id === person.hubspotContactId,
      comparison: compareWithHubspot(person, c),
    })),
  };
}

let crmProperty: { exists: boolean; at: number } | null = null;
/**
 * La propriété de contact « crm_agris_url » existe-t-elle dans HubSpot ? Le lien vers la fiche du CRM n'y est écrit
 * que dans ce cas (le compte HubSpot du CNA n'a plus de propriétés personnalisées disponibles). Vérifié une fois par heure.
 */
async function crmUrlPropertyExists(): Promise<boolean> {
  if (crmProperty && Date.now() - crmProperty.at < 3600_000) return crmProperty.exists;
  const { status } = await call(`/crm/v3/properties/contacts/${CRM_URL_PROPERTY}`);
  crmProperty = { exists: status === 200, at: Date.now() };
  return crmProperty.exists;
}

const FIELD_LABELS: Record<HubspotField, string> = {
  firstName: "Prénom",
  lastName: "Nom",
  email: "Email",
  phone: "Téléphone",
  address: "Adresse",
  postalCode: "Code postal",
  city: "Commune",
  country: "Pays",
};

/**
 * Lie la personne au contact HubSpot et, au choix : reprend dans le CRM des valeurs de HubSpot (`pull`, propriété
 * HubSpot par champ : firstname, lastname, email, phone, mobilephone, address, zip, city, country), complète HubSpot
 * avec les valeurs du CRM (`push` : prénom, nom, email, téléphone, adresse, code postal, commune, pays).
 * L'adresse se reprend d'un bloc (pullValues) et recalcule le point de la personne (updatePerson).
 * Le contact HubSpot reçoit le lien vers la fiche du CRM. Tracé dans l'historique de modification de la personne.
 */
export async function syncWithHubspot(
  personId: number,
  input: { contactId: string; pull?: Partial<Record<HubspotField, HubspotProperty>>; push?: HubspotField[] },
  ctx: { authorId: number | null },
) {
  const person = await loadPerson(personId);
  const contact = await getContact(input.contactId);
  if (!contact) throw new HubspotError("Contact HubSpot introuvable (supprimé ?)");
  // 1. HubSpot → CRM : passe par updatePerson (normalisation, localisation, historique)
  const pulled = pullValues(person, contact, input.pull ?? {});
  if (Object.keys(pulled).length) await updatePerson(personId, pulled, { authorId: ctx.authorId, origin: "web", note: "Repris de HubSpot" });

  // 2. CRM → HubSpot, avec le lien vers la fiche du CRM
  const after = Object.keys(pulled).length ? await loadPerson(personId) : person;
  const properties: Record<string, string> = {};
  const hubspotChanges: Record<string, { from: string | null; to: string }> = {};
  for (const field of input.push ?? []) {
    const value = after[field];
    if (!value) continue;
    Object.assign(properties, hubspotProperties(field, value));
    hubspotChanges[FIELD_LABELS[field]] = { from: field === "country" ? contact.country : hubspotValue(contact, HUBSPOT_FIELDS[field]), to: field === "country" ? countryName(value) : value };
  }
  if (contact.crmUrl !== crmPersonUrl(personId) && (await crmUrlPropertyExists())) properties[CRM_URL_PROPERTY] = crmPersonUrl(personId);
  if (Object.keys(properties).length) {
    const { status, data } = await call<{ message?: string; category?: string }>(`/crm/v3/objects/contacts/${encodeURIComponent(contact.id)}`, {
      method: "PATCH",
      body: { properties },
    });
    if (status !== 200) throw new HubspotError(errorMessage(status, data));
  }

  const newlyLinked = person.hubspotContactId !== contact.id;
  await db.update(persons).set({ hubspotContactId: contact.id, hubspotSyncedAt: new Date() }).where(eq(persons.id, personId));
  if (newlyLinked || Object.keys(hubspotChanges).length) {
    await recordEvent({
      subjects: [{ type: "person", id: personId }],
      kind: "updated",
      text: Object.keys(hubspotChanges).length ? "Fiche HubSpot complétée" : "Fiche liée au contact HubSpot",
      data: { hubspot: { contactId: contact.id, ...(Object.keys(hubspotChanges).length ? { changes: hubspotChanges } : {}) } },
      authorId: ctx.authorId,
      origin: "web",
    });
  }
  return { contactId: contact.id };
}

/**
 * Crée le contact HubSpot à partir de la fiche (prénom, nom, email, téléphone, adresse) et le lie à la personne.
 * Refusé si la personne est déjà liée à un contact qui existe toujours. Email déjà pris par un autre contact :
 * erreur indiquant ce contact (à lier plutôt que créer).
 */
export async function createHubspotContact(personId: number, ctx: { authorId: number | null }) {
  const person = await loadPerson(personId);
  if (person.hubspotContactId && (await getContact(person.hubspotContactId))) throw new HubspotError("Cette personne est déjà liée à un contact HubSpot");
  const properties = newContactProperties(person);
  if (await crmUrlPropertyExists()) properties[CRM_URL_PROPERTY] = crmPersonUrl(personId);
  const { status, data } = await call<{ id?: string; message?: string; category?: string }>("/crm/v3/objects/contacts", { method: "POST", body: { properties } });
  if (status === 409) {
    const existing = data.message?.match(/Existing ID:\s*(\d+)/)?.[1];
    throw new HubspotError(`HubSpot : un contact a déjà l'email ${person.email}${existing ? ` (contact #${existing})` : ""} : le lier plutôt que créer`);
  }
  if (status !== 201 || !data.id) throw new HubspotError(errorMessage(status, data));
  await db.update(persons).set({ hubspotContactId: data.id, hubspotSyncedAt: new Date() }).where(eq(persons.id, personId));
  await recordEvent({
    subjects: [{ type: "person", id: personId }],
    kind: "updated",
    text: "Contact HubSpot créé à partir de la fiche",
    data: { hubspot: { contactId: data.id, created: true } },
    authorId: ctx.authorId,
    origin: "web",
  });
  return { contactId: data.id };
}

export { HubspotError };
