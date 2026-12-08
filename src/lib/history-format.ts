/**
 * Détail lisible d'un événement d'historique (règles pures, testées) : champs modifiés avec valeur avant → après,
 * tags, liens, projets, structures et personnes ajoutés ou retirés. Les noms (tags, projets…) sont résolus
 * en amont (listEvents) et passés dans `names`.
 */
import { formatPhone } from "./normalize";

export const FIELD_LABELS: Record<string, string> = {
  name: "Nom",
  firstName: "Prénom",
  lastName: "Nom",
  description: "Description",
  notes: "Notes",
  jobTitle: "Fonction",
  address: "Adresse",
  postalCode: "Code postal",
  city: "Commune",
  inseeCode: "Code INSEE",
  department: "Département",
  country: "Pays",
  region: "Région",
  lat: "Latitude",
  lng: "Longitude",
  geoPrecision: "Précision du point",
  sizeHa: "Surface (ha)",
  uth: "UTH",
  particularities: "Particularités",
  equipment: "Parc matériel",
  email: "Email",
  phone: "Téléphone",
  website: "Site web",
  type: "Type",
  status: "Statut",
  statusReason: "Raison du statut",
  reviewNote: "À vérifier",
  contactProcedure: "Procédure de contact",
  sourcePersonId: "Personne source",
  isAdvisor: "Personne relais",
  isFarmer: "Agriculteur",
  /** Ancien champ (supprimé), pour les événements anciens */
  hubspotOptIn: "Accord HubSpot",
  startDate: "Début",
  endDate: "Fin",
};

/** Coordonnées : le point bouge à chaque géocodage, inutile de le détailler en plus de l'adresse */
const HIDDEN_FIELDS = new Set(["lat", "lng"]);

export type Names = Partial<Record<"tag" | "project" | "structure" | "farm" | "person", Map<number, string>>>;

const EMPTY = "(vide)";

export function formatValue(field: string, value: unknown): string {
  if (value == null || value === "") return EMPTY;
  if (typeof value === "boolean") return value ? "oui" : "non";
  if (field === "status") return value === "active" ? "sollicitable" : value === "do_not_contact" ? "ne plus solliciter" : String(value);
  if (field === "phone") return formatPhone(String(value)) || String(value);
  return String(value).trim();
}

/** Ligne de détail : champ modifié (avant / après) ou liste d'éléments ajoutés ou retirés */
export type HistoryDetail = { label: string; from?: string; to?: string; value?: string };

const name = (names: Names, kind: keyof Names, id: number) => names[kind]?.get(id) ?? `#${id}`;
const list = (items: string[]) => items.join(", ");
/** Noms connus, puis le nombre d'éléments supprimés depuis (leur nom n'est plus en base) */
const namedList = (names: Names, kind: keyof Names, l: number[]) => {
  const known = l.filter((id) => names[kind]?.has(id)).map((id) => names[kind]!.get(id)!);
  const gone = l.length - known.length;
  return list([...known, ...(gone ? [`${gone} supprimé${gone > 1 ? "s" : ""} depuis`] : [])]);
};
const ids = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x): x is number => typeof x === "number") : []);
/** Projet ajouté : id d'un projet existant ou nom d'un projet créé à la volée */
const projectRef = (names: Names, p: unknown) => (typeof p === "number" ? name(names, "project", p) : String(p));
const linkLabel = (l: { url?: string; title?: string | null }) => l.title || l.url || "";

/** Les identifiants à résoudre en noms pour afficher le détail d'un événement */
export function referencedIds(data: unknown): Record<keyof Names, number[]> {
  const out: Record<keyof Names, number[]> = { tag: [], project: [], structure: [], farm: [], person: [] };
  if (!data || typeof data !== "object") return out;
  const d = data as Record<string, unknown>;
  out.tag.push(...ids(d.addedTagIds), ...ids(d.removedTagIds));
  out.project.push(...ids(d.addedProjectIds), ...ids(d.removedProjectIds), ...ids(d.addedProjects));
  if (Array.isArray(d.projectNotes)) out.project.push(...d.projectNotes.map((n: { projectId: number }) => n.projectId));
  out.structure.push(...ids(d.addedStructureIds), ...ids(d.removedStructureIds));
  out.farm.push(...ids(d.addedFarmIds), ...ids(d.removedFarmIds));
  out.person.push(...ids(d.addedPersonIds), ...ids(d.removedPersonIds));
  const changes = d.changes as Record<string, { from: unknown; to: unknown }> | undefined;
  if (changes?.sourcePersonId) out.person.push(...ids([changes.sourcePersonId.from, changes.sourcePersonId.to]));
  return out;
}

/** Détail d'un événement : { Commune, Rennes → Vitré }, { Tags ajoutés : Blé, Orge }… */
export function describeEventData(data: unknown, names: Names = {}): HistoryDetail[] {
  if (!data || typeof data !== "object") return [];
  const d = data as Record<string, unknown>;
  const lines: HistoryDetail[] = [];
  const changes = (d.changes ?? {}) as Record<string, { from: unknown; to: unknown }>;
  for (const [field, { from, to }] of Object.entries(changes)) {
    if (HIDDEN_FIELDS.has(field)) continue;
    const label = FIELD_LABELS[field] ?? field;
    const fmt = (v: unknown) => (field === "sourcePersonId" && typeof v === "number" ? name(names, "person", v) : formatValue(field, v));
    lines.push({ label, from: fmt(from), to: fmt(to) });
  }
  const named = (key: string, kind: keyof Names, label: string) => {
    const l = ids(d[key]);
    if (l.length) lines.push({ label, value: namedList(names, kind, l) });
  };
  named("addedTagIds", "tag", "Tags ajoutés");
  named("removedTagIds", "tag", "Tags retirés");
  if (Array.isArray(d.addedProjects) && d.addedProjects.length) lines.push({ label: "Projets ajoutés", value: list(d.addedProjects.map((p) => projectRef(names, p))) });
  named("addedProjectIds", "project", "Projets ajoutés");
  named("removedProjectIds", "project", "Projets retirés");
  if (Array.isArray(d.projectNotes)) {
    for (const n of d.projectNotes as { projectId: number; from: string | null; to: string | null }[]) {
      lines.push({ label: `Commentaire du projet ${name(names, "project", n.projectId)}`, from: formatValue("note", n.from), to: formatValue("note", n.to) });
    }
  }
  named("addedStructureIds", "structure", "Structures ajoutées");
  named("removedStructureIds", "structure", "Structures retirées");
  named("addedFarmIds", "farm", "Fermes ajoutées");
  named("removedFarmIds", "farm", "Fermes retirées");
  named("addedPersonIds", "person", "Personnes ajoutées");
  named("removedPersonIds", "person", "Personnes retirées");
  for (const [key, label] of [
    ["addedLinks", "Liens ajoutés"],
    ["removedLinks", "Liens retirés"],
    ["skippedLinks", "Vidéos non ajoutées (déjà présentées par une page Triple Performance)"],
  ] as const) {
    const l = Array.isArray(d[key]) ? (d[key] as { url?: string; title?: string | null }[]).map(linkLabel).filter(Boolean) : [];
    if (l.length) lines.push({ label, value: list(l) });
  }
  // Rapprochement HubSpot (fiche personne) : valeurs écrites dans le contact HubSpot
  const hubspot = d.hubspot as { contactId?: string; created?: boolean; changes?: Record<string, { from: string | null; to: string }> } | undefined;
  if (hubspot) {
    if (hubspot.changes) for (const [label, c] of Object.entries(hubspot.changes)) lines.push({ label: `HubSpot – ${label}`, from: formatValue(label === "Téléphone" ? "phone" : "", c.from), to: formatValue(label === "Téléphone" ? "phone" : "", c.to) });
    else if (hubspot.contactId) lines.push({ label: hubspot.created ? "Contact HubSpot créé" : "Contact HubSpot lié", value: `#${hubspot.contactId}` });
  }
  if (d.link) lines.push({ label: "Lien personne–ferme ajouté", value: `${d.link === "advisor" ? "personne relais" : "contact"}${d.role ? ` (${d.role})` : ""}` });
  if (d.unlink) lines.push({ label: "Lien personne–ferme retiré", value: d.unlink === "advisor" ? "personne relais" : "contact" });
  return lines;
}
