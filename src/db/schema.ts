/**
 * Schéma de la base de données (MySQL 8, Drizzle ORM).
 *
 * Choix de modélisation :
 * - `persons` regroupe agriculteurs ET conseillers (un conseiller peut aussi être agriculteur).
 *   Le rôle "agriculteur" vient du lien avec une ferme (`farm_contacts`), le rôle "conseiller"
 *   du flag `is_advisor` et des liens `advisor_farms`.
 * - Les vocabulaires autocomplétés (ateliers/OTEX, cultures, leviers, élevages, sols, labels)
 *   sont dans une table unique `tags` avec une catégorie : cela simplifie les facettes de recherche.
 * - L'historique (`history_events`) peut concerner plusieurs sujets à la fois (ferme, personne,
 *   structure) via `history_subjects` ; une fusion de fermes réaffecte simplement les sujets.
 *
 * Après modification : `bun run db:generate` puis `bun run db:migrate`.
 */
import { relations, sql } from "drizzle-orm";
import { geoPrecisions } from "../lib/geo-rules";
import { interactionKinds } from "../lib/history-kinds";

export { interactionKinds };
import {
  bigint,
  boolean,
  datetime,
  decimal,
  index,
  json,
  type AnyMySqlColumn,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

const id = () => serial("id").primaryKey();
const fk = (name: string) => bigint(name, { mode: "number", unsigned: true });
const createdAt = () => timestamp("created_at").notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at")
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`)
    .onUpdateNow();

export const contactStatus = ["active", "do_not_contact"] as const;

// ---------------------------------------------------------------------------
// Utilisateurs (connexion Google Workspace) et sessions
// ---------------------------------------------------------------------------

export const users = mysqlTable("users", {
  id: id(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  name: varchar("name", { length: 255 }).notNull(),
  picture: varchar("picture", { length: 1024 }),
  googleSub: varchar("google_sub", { length: 255 }).notNull().unique(),
  isAdmin: boolean("is_admin").notNull().default(false),
  createdAt: createdAt(),
  lastLoginAt: timestamp("last_login_at"),
});

export const sessions = mysqlTable(
  "sessions",
  {
    /** SHA-256 du jeton de session (le jeton en clair n'est que dans le cookie) */
    id: varchar("id", { length: 64 }).primaryKey(),
    userId: fk("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: datetime("expires_at").notNull(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/**
 * Liens de connexion à usage unique, créés en ligne de commande (`bun run auth:login-link`) :
 * connexion sans Google, pour les tests automatisés (navigateur piloté par Claude) ou un dépannage.
 */
export const loginTokens = mysqlTable(
  "login_tokens",
  {
    id: id(),
    userId: fk("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** SHA-256 du jeton (le jeton en clair n'est que dans le lien) */
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    expiresAt: datetime("expires_at").notNull(),
    usedAt: datetime("used_at"),
    createdAt: createdAt(),
  },
  (t) => [index("login_tokens_user_idx").on(t.userId)],
);

/** Jetons d'API personnels, utilisés par le serveur MCP (Claude) */
/**
 * Clients OAuth du MCP (Claude…), inscrits automatiquement par enregistrement dynamique (RFC 7591) :
 * l'utilisateur n'a qu'à ajouter l'URL /mcp comme connecteur, puis autoriser l'accès après connexion.
 */
export const oauthClients = mysqlTable("oauth_clients", {
  /** client_id public, aléatoire */
  id: varchar("id", { length: 64 }).primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  redirectUris: json("redirect_uris").$type<string[]>().notNull(),
  createdAt: createdAt(),
});

/** Codes d'autorisation OAuth (à usage unique, quelques minutes, PKCE obligatoire) */
export const oauthCodes = mysqlTable("oauth_codes", {
  /** SHA-256 du code */
  id: varchar("id", { length: 64 }).primaryKey(),
  clientId: varchar("client_id", { length: 64 }).notNull().references(() => oauthClients.id, { onDelete: "cascade" }),
  userId: fk("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: varchar("code_challenge", { length: 128 }).notNull(),
  expiresAt: datetime("expires_at").notNull(),
  usedAt: datetime("used_at"),
});

/**
 * Jetons d'accès au MCP : créés à la main sur /compte (sans expiration), ou par OAuth (une ligne par connexion
 * autorisée : jeton d'accès court renouvelé avec le jeton de renouvellement, qui change à chaque fois).
 */
export const apiTokens = mysqlTable("api_tokens", {
  id: id(),
  userId: fk("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
  /** Connexion OAuth : client, expiration du jeton d'accès, SHA-256 du jeton de renouvellement */
  clientId: varchar("client_id", { length: 64 }).references(() => oauthClients.id, { onDelete: "cascade" }),
  expiresAt: datetime("expires_at"),
  refreshHash: varchar("refresh_hash", { length: 64 }).unique(),
  createdAt: createdAt(),
  lastUsedAt: timestamp("last_used_at"),
  revokedAt: timestamp("revoked_at"),
});

// ---------------------------------------------------------------------------
// Fermes
// ---------------------------------------------------------------------------

export const farms = mysqlTable(
  "farms",
  {
    id: id(),
    name: varchar("name", { length: 255 }).notNull(),
    description: text("description"),
    address: varchar("address", { length: 500 }),
    postalCode: varchar("postal_code", { length: 10 }),
    city: varchar("city", { length: 255 }),
    /** Code département (ex. "35", "2A", "971"), déduit du géocodage ; France seulement */
    department: varchar("department", { length: 3 }),
    /** Pays (ISO 3166-1 alpha-2) ; le CRM fonctionne partout, France par défaut */
    country: varchar("country", { length: 2 }).notNull().default("FR"),
    /** Hors de France : région, province ou État (texte libre) */
    region: varchar("region", { length: 255 }),
    /** Code INSEE de la commune */
    inseeCode: varchar("insee_code", { length: 5 }),
    lat: decimal("lat", { precision: 9, scale: 6, mode: "number" }),
    lng: decimal("lng", { precision: 9, scale: 6, mode: "number" }),
    /** Précision du point calculé automatiquement (adresse, rue, lieu-dit, commune, département) ; null = point saisi */
    geoPrecision: mysqlEnum("geo_precision", geoPrecisions),
    sizeHa: decimal("size_ha", { precision: 10, scale: 2, mode: "number" }),
    /** Unités de travail humain */
    uth: decimal("uth", { precision: 5, scale: 2, mode: "number" }),
    particularities: text("particularities"),
    /** Parc matériel : texte libre, un matériel par ligne, marque et modèle tels que cités (« Semoir Amazone Condor 12 m ») */
    equipment: text("equipment"),
    /** Coordonnées propres à la ferme (ex. email du GAEC), distinctes de celles des contacts */
    email: varchar("email", { length: 255 }),
    phone: varchar("phone", { length: 32 }),
    /** Fiche à vérifier : motif (nom provisoire, adresse approximative…) ; null = rien à vérifier */
    reviewNote: varchar("review_note", { length: 500 }),
    /** Personne grâce à qui on a eu cette fiche */
    sourcePersonId: fk("source_person_id").references((): AnyMySqlColumn => persons.id, { onDelete: "set null" }),
    status: mysqlEnum("status", contactStatus).notNull().default("active"),
    statusReason: varchar("status_reason", { length: 500 }),
    /** Procédure de contact : comment joindre la ferme ou la personne (passer par…, horaires, canal préféré) */
    contactProcedure: text("contact_procedure"),
    /** Si la ferme a été fusionnée dans une autre, id de la ferme conservée */
    mergedIntoId: fk("merged_into_id"),
    createdBy: fk("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("farms_name_idx").on(t.name),
    index("farms_department_idx").on(t.department),
    index("farms_country_idx").on(t.country),
    index("farms_status_idx").on(t.status),
    index("farms_phone_idx").on(t.phone),
    index("farms_email_idx").on(t.email),
  ],
);

export const linkKinds = ["triple_performance", "website", "article", "video", "other"] as const;

/** Colonnes d'un lien (ferme ou personne) : URL, type, et aperçu OpenGraph lu à l'ajout (voir link-preview.ts) */
const linkColumns = () => ({
  url: varchar("url", { length: 2048 }).notNull(),
  label: varchar("label", { length: 255 }),
  kind: mysqlEnum("kind", linkKinds).notNull().default("other"),
  title: varchar("title", { length: 500 }),
  description: text("description"),
  imageUrl: varchar("image_url", { length: 2048 }),
  siteName: varchar("site_name", { length: 255 }),
  faviconUrl: varchar("favicon_url", { length: 2048 }),
  previewFetchedAt: datetime("preview_fetched_at"),
  /** Date de création / publication de la page (lue avec l'aperçu) */
  publishedAt: datetime("published_at"),
  /** Page Triple Performance d'une vidéo : URL de la vidéo (propriété « A une URL de vidéo ») ; la vidéo seule est alors redondante */
  videoUrl: varchar("video_url", { length: 2048 }),
  createdAt: createdAt(),
});

export const farmLinks = mysqlTable(
  "farm_links",
  {
    id: id(),
    farmId: fk("farm_id").notNull().references(() => farms.id, { onDelete: "cascade" }),
    ...linkColumns(),
  },
  (t) => [index("farm_links_farm_idx").on(t.farmId)],
);

// ---------------------------------------------------------------------------
// Personnes : agriculteurs et conseillers
// ---------------------------------------------------------------------------

export const persons = mysqlTable(
  "persons",
  {
    id: id(),
    firstName: varchar("first_name", { length: 255 }),
    lastName: varchar("last_name", { length: 255 }).notNull(),
    /** Téléphone normalisé E.164 (+33…) — voir src/lib/normalize.ts */
    phone: varchar("phone", { length: 32 }),
    email: varchar("email", { length: 255 }),
    jobTitle: varchar("job_title", { length: 255 }),
    /** Présentation de la personne (parcours, pratiques, rôle) ; les notes restent pour l'usage interne */
    description: text("description"),
    notes: text("notes"),
    isAdvisor: boolean("is_advisor").notNull().default(false),
    /** Agriculteur : renseigné à la main, pas déduit des fermes (un conseiller GIEE peut être contact d'une ferme) ; on peut être les deux */
    isFarmer: boolean("is_farmer").notNull().default(false),
    /** Localisation de la personne (utile pour les conseillers sans ferme : carte des conseillers) */
    address: varchar("address", { length: 500 }),
    city: varchar("city", { length: 255 }),
    postalCode: varchar("postal_code", { length: 10 }),
    department: varchar("department", { length: 3 }),
    country: varchar("country", { length: 2 }).notNull().default("FR"),
    region: varchar("region", { length: 255 }),
    lat: decimal("lat", { precision: 9, scale: 6, mode: "number" }),
    lng: decimal("lng", { precision: 9, scale: 6, mode: "number" }),
    /** Précision du point calculé automatiquement (adresse, rue, lieu-dit, commune, département) ; null = point saisi */
    geoPrecision: mysqlEnum("geo_precision", geoPrecisions),
    reviewNote: varchar("review_note", { length: 500 }),
    status: mysqlEnum("status", contactStatus).notNull().default("active"),
    statusReason: varchar("status_reason", { length: 500 }),
    /** Procédure de contact : comment joindre la ferme ou la personne (passer par…, horaires, canal préféré) */
    contactProcedure: text("contact_procedure"),
    /** Contact HubSpot rapproché à la main depuis la fiche (voir hubspot.ts) */
    hubspotContactId: varchar("hubspot_contact_id", { length: 64 }),
    hubspotSyncedAt: timestamp("hubspot_synced_at"),
    createdBy: fk("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("persons_name_idx").on(t.lastName, t.firstName),
    index("persons_email_idx").on(t.email),
    index("persons_phone_idx").on(t.phone),
    index("persons_advisor_idx").on(t.isAdvisor),
  ],
);

/** Liens d'une personne (page Triple Performance, profil, vidéo…) */
export const personLinks = mysqlTable(
  "person_links",
  {
    id: id(),
    personId: fk("person_id").notNull().references(() => persons.id, { onDelete: "cascade" }),
    ...linkColumns(),
  },
  (t) => [index("person_links_person_idx").on(t.personId)],
);

/** Agriculteurs (contacts) d'une ferme — n-n */
export const farmContacts = mysqlTable(
  "farm_contacts",
  {
    farmId: fk("farm_id").notNull().references(() => farms.id, { onDelete: "cascade" }),
    personId: fk("person_id").notNull().references(() => persons.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 255 }),
    isPrimary: boolean("is_primary").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.farmId, t.personId] }), index("farm_contacts_person_idx").on(t.personId)],
);

/** Conseillers en lien avec une ferme — n-n */
export const advisorFarms = mysqlTable(
  "advisor_farms",
  {
    advisorId: fk("advisor_id").notNull().references(() => persons.id, { onDelete: "cascade" }),
    farmId: fk("farm_id").notNull().references(() => farms.id, { onDelete: "cascade" }),
    note: varchar("note", { length: 500 }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.advisorId, t.farmId] }), index("advisor_farms_farm_idx").on(t.farmId)],
);

// ---------------------------------------------------------------------------
// Structures (lycées agricoles, chambres, instituts techniques, CFPPA, réseaux…)
// ---------------------------------------------------------------------------

export const structureTypes = [
  "lycee_agricole",
  "chambre_agriculture",
  "institut_technique",
  "cfppa",
  "reseau",
  "cooperative",
  "association",
  "entreprise",
  "autre",
] as const;

export const structures = mysqlTable(
  "structures",
  {
    id: id(),
    name: varchar("name", { length: 255 }).notNull(),
    type: mysqlEnum("type", structureTypes).notNull().default("autre"),
    description: text("description"),
    website: varchar("website", { length: 2048 }),
    city: varchar("city", { length: 255 }),
    department: varchar("department", { length: 3 }),
    country: varchar("country", { length: 2 }).notNull().default("FR"),
    region: varchar("region", { length: 255 }),
    lat: decimal("lat", { precision: 9, scale: 6, mode: "number" }),
    lng: decimal("lng", { precision: 9, scale: 6, mode: "number" }),
    /** Précision du point calculé (null = point saisi) ; voir geo-rules.ts */
    geoPrecision: mysqlEnum("geo_precision", geoPrecisions),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("structures_name_uq").on(t.name)],
);

export const personStructures = mysqlTable(
  "person_structures",
  {
    personId: fk("person_id").notNull().references(() => persons.id, { onDelete: "cascade" }),
    structureId: fk("structure_id").notNull().references(() => structures.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 255 }),
  },
  (t) => [primaryKey({ columns: [t.personId, t.structureId] }), index("person_structures_structure_idx").on(t.structureId)],
);

export const farmStructures = mysqlTable(
  "farm_structures",
  {
    farmId: fk("farm_id").notNull().references(() => farms.id, { onDelete: "cascade" }),
    structureId: fk("structure_id").notNull().references(() => structures.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.farmId, t.structureId] }), index("farm_structures_structure_idx").on(t.structureId)],
);

// ---------------------------------------------------------------------------
// Vocabulaires autocomplétés (tags)
// ---------------------------------------------------------------------------

export const tagCategories = [
  "atelier", // OTEX
  "culture",
  "levier", // caractéristiques et leviers mis en œuvre
  "elevage",
  "sol",
  "label", // labels et cahiers des charges (AB, HVE, Label Haie, Label Rouge…)
] as const;
export type TagCategory = (typeof tagCategories)[number];

export const tags = mysqlTable(
  "tags",
  {
    id: id(),
    category: mysqlEnum("category", tagCategories).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    /** Provenance : liste Triple Performance importée, ou ajout manuel */
    source: mysqlEnum("source", ["triple_performance", "manual"]).notNull().default("manual"),
    /** Identifiant / titre de page dans Triple Performance */
    externalId: varchar("external_id", { length: 255 }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("tags_category_name_uq").on(t.category, t.name)],
);

export const farmTags = mysqlTable(
  "farm_tags",
  {
    farmId: fk("farm_id").notNull().references(() => farms.id, { onDelete: "cascade" }),
    tagId: fk("tag_id").notNull().references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.farmId, t.tagId] }), index("farm_tags_tag_idx").on(t.tagId)],
);

/** Thématiques d'une personne (ex. conseiller spécialiste ABC, céréales) — même vocabulaire que les fermes */
export const personTags = mysqlTable(
  "person_tags",
  {
    personId: fk("person_id").notNull().references(() => persons.id, { onDelete: "cascade" }),
    tagId: fk("tag_id").notNull().references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.personId, t.tagId] }), index("person_tags_tag_idx").on(t.tagId)],
);

// ---------------------------------------------------------------------------
// Projets
// ---------------------------------------------------------------------------

export const projects = mysqlTable("projects", {
  id: id(),
  name: varchar("name", { length: 255 }).notNull().unique(),
  description: text("description"),
  startDate: datetime("start_date"),
  endDate: datetime("end_date"),
  createdAt: createdAt(),
});

/** Liens d'un projet (page Triple Performance, dossier ou document Google Drive…) */
export const projectLinks = mysqlTable(
  "project_links",
  {
    id: id(),
    projectId: fk("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    ...linkColumns(),
  },
  (t) => [index("project_links_project_idx").on(t.projectId)],
);

export const projectFarms = mysqlTable(
  "project_farms",
  {
    projectId: fk("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    farmId: fk("farm_id").notNull().references(() => farms.id, { onDelete: "cascade" }),
    note: varchar("note", { length: 500 }),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.farmId] }), index("project_farms_farm_idx").on(t.farmId)],
);

export const projectPersons = mysqlTable(
  "project_persons",
  {
    projectId: fk("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    personId: fk("person_id").notNull().references(() => persons.id, { onDelete: "cascade" }),
    note: varchar("note", { length: 500 }),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.personId] }), index("project_persons_person_idx").on(t.personId)],
);

// ---------------------------------------------------------------------------
// Historique des interactions et modifications
// ---------------------------------------------------------------------------

export const historyKinds = [
  ...interactionKinds,
  "created",
  "updated",
  "status_changed",
  "merged",
  "imported",
  "deleted", // suppression d'une fiche liée (noté sur les fiches qui lui étaient liées)
  "publication", // page d'un lien ajouté (vidéo, page Triple Performance…), datée de sa création
] as const;

export const historyEvents = mysqlTable(
  "history_events",
  {
    id: id(),
    occurredAt: datetime("occurred_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    /** Utilisateur auteur (null si import/automatisme) */
    authorId: fk("author_id").references(() => users.id, { onDelete: "set null" }),
    kind: mysqlEnum("kind", historyKinds).notNull().default("note"),
    text: text("text"),
    /** Détails structurés (diff des champs modifiés, source d'import, etc.) */
    data: json("data"),
    /** "web", "mcp", "import", "hubspot"… */
    origin: varchar("origin", { length: 32 }).notNull().default("web"),
    createdAt: createdAt(),
  },
  (t) => [index("history_events_occurred_idx").on(t.occurredAt)],
);

export const historySubjectTypes = ["farm", "person", "structure", "project"] as const;
export type HistorySubjectType = (typeof historySubjectTypes)[number];

export const historySubjects = mysqlTable(
  "history_subjects",
  {
    eventId: fk("event_id").notNull().references(() => historyEvents.id, { onDelete: "cascade" }),
    subjectType: mysqlEnum("subject_type", historySubjectTypes).notNull(),
    subjectId: fk("subject_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.subjectType, t.subjectId] }),
    index("history_subjects_subject_idx").on(t.subjectType, t.subjectId),
  ],
);

// ---------------------------------------------------------------------------
// Dédoublonnage : paires de fermes explicitement déclarées distinctes
// ---------------------------------------------------------------------------

export const farmDuplicateDismissals = mysqlTable(
  "farm_duplicate_dismissals",
  {
    /** Toujours farmIdA < farmIdB */
    farmIdA: fk("farm_id_a").notNull().references(() => farms.id, { onDelete: "cascade" }),
    farmIdB: fk("farm_id_b").notNull().references(() => farms.id, { onDelete: "cascade" }),
    decidedBy: fk("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.farmIdA, t.farmIdB] })],
);

// ---------------------------------------------------------------------------
// Relations (API de requêtes Drizzle)
// ---------------------------------------------------------------------------

export const farmsRelations = relations(farms, ({ many, one }) => ({
  contacts: many(farmContacts),
  advisors: many(advisorFarms),
  structures: many(farmStructures),
  tags: many(farmTags),
  links: many(farmLinks),
  projects: many(projectFarms),
  sourcePerson: one(persons, { fields: [farms.sourcePersonId], references: [persons.id] }),
}));

export const personsRelations = relations(persons, ({ many }) => ({
  tags: many(personTags),
  farms: many(farmContacts),
  advisedFarms: many(advisorFarms),
  structures: many(personStructures),
  projects: many(projectPersons),
  links: many(personLinks),
}));

export const farmContactsRelations = relations(farmContacts, ({ one }) => ({
  farm: one(farms, { fields: [farmContacts.farmId], references: [farms.id] }),
  person: one(persons, { fields: [farmContacts.personId], references: [persons.id] }),
}));

export const advisorFarmsRelations = relations(advisorFarms, ({ one }) => ({
  advisor: one(persons, { fields: [advisorFarms.advisorId], references: [persons.id] }),
  farm: one(farms, { fields: [advisorFarms.farmId], references: [farms.id] }),
}));

export const structuresRelations = relations(structures, ({ many }) => ({
  persons: many(personStructures),
  farms: many(farmStructures),
}));

export const personStructuresRelations = relations(personStructures, ({ one }) => ({
  person: one(persons, { fields: [personStructures.personId], references: [persons.id] }),
  structure: one(structures, { fields: [personStructures.structureId], references: [structures.id] }),
}));

export const farmStructuresRelations = relations(farmStructures, ({ one }) => ({
  farm: one(farms, { fields: [farmStructures.farmId], references: [farms.id] }),
  structure: one(structures, { fields: [farmStructures.structureId], references: [structures.id] }),
}));

export const tagsRelations = relations(tags, ({ many }) => ({ farms: many(farmTags), persons: many(personTags) }));

export const personTagsRelations = relations(personTags, ({ one }) => ({
  person: one(persons, { fields: [personTags.personId], references: [persons.id] }),
  tag: one(tags, { fields: [personTags.tagId], references: [tags.id] }),
}));

export const farmTagsRelations = relations(farmTags, ({ one }) => ({
  farm: one(farms, { fields: [farmTags.farmId], references: [farms.id] }),
  tag: one(tags, { fields: [farmTags.tagId], references: [tags.id] }),
}));

export const farmLinksRelations = relations(farmLinks, ({ one }) => ({
  farm: one(farms, { fields: [farmLinks.farmId], references: [farms.id] }),
}));

export const personLinksRelations = relations(personLinks, ({ one }) => ({
  person: one(persons, { fields: [personLinks.personId], references: [persons.id] }),
}));

export const projectsRelations = relations(projects, ({ many }) => ({
  farms: many(projectFarms),
  persons: many(projectPersons),
  links: many(projectLinks),
}));

export const projectLinksRelations = relations(projectLinks, ({ one }) => ({
  project: one(projects, { fields: [projectLinks.projectId], references: [projects.id] }),
}));

export const projectFarmsRelations = relations(projectFarms, ({ one }) => ({
  project: one(projects, { fields: [projectFarms.projectId], references: [projects.id] }),
  farm: one(farms, { fields: [projectFarms.farmId], references: [farms.id] }),
}));

export const projectPersonsRelations = relations(projectPersons, ({ one }) => ({
  project: one(projects, { fields: [projectPersons.projectId], references: [projects.id] }),
  person: one(persons, { fields: [projectPersons.personId], references: [persons.id] }),
}));

export const historyEventsRelations = relations(historyEvents, ({ many, one }) => ({
  subjects: many(historySubjects),
  author: one(users, { fields: [historyEvents.authorId], references: [users.id] }),
}));

export const historySubjectsRelations = relations(historySubjects, ({ one }) => ({
  event: one(historyEvents, { fields: [historySubjects.eventId], references: [historyEvents.id] }),
}));

export type Farm = typeof farms.$inferSelect;
export type Person = typeof persons.$inferSelect;
export type Structure = typeof structures.$inferSelect;
export type Tag = typeof tags.$inferSelect;
export type User = typeof users.$inferSelect;
