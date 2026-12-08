/**
 * Service "fermes" : recherche multicritère à facettes, fiche complète, création rapide.
 * Utilisé à la fois par les pages web, l'API et le serveur MCP : toute la logique métier est ici.
 */
import { and, asc, eq, inArray, isNull, like, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, type Executor } from "@/db";
import {
  advisorFarms,
  farmContacts,
  farmLinks,
  farms,
  farmStructures,
  farmTags,
  persons,
  projectFarms,
  projects,
  structures,
  tagCategories,
  tags,
  linkKinds,
} from "@/db/schema";
import { diff, listEvents, recordEvent } from "./history";
import { containsTerm, historyMatch, matchExcerpts, type SearchMatch } from "./text-search";
import { departmentFromPostalCode, emptyToNull, normalizeEmail, normalizePhone, strictEmail, strictPhone } from "./normalize";
import { DEFAULT_COUNTRY, isFrance } from "./countries";
import { countryField } from "./country-field";
export { countryField };
import { bboxSchema } from "./bbox";
import { recordLinkPublications, refreshMissingPreviews, withoutRedundantVideos, withPreviews } from "./link-preview";
import { geoPrecisions } from "./geo-rules";
import { completeLocation } from "./geocode";
import { syncFarmContactsLocation, syncPersonLocations } from "./person-location";
import { isSamePerson } from "./person-rules";
import { findOrCreateProject } from "./projects";
import { findOrCreateStructure, structureRef } from "./structures";

// ---------------------------------------------------------------------------
// Recherche
// ---------------------------------------------------------------------------

export const farmSearchSchema = z.object({
  q: z.string().trim().optional(),
  tagIds: z.array(z.coerce.number().int()).default([]),
  departments: z.array(z.string()).default([]),
  /** Pays (codes ISO) */
  countries: z.array(z.string()).default([]),
  structureId: z.coerce.number().int().optional(),
  advisorId: z.coerce.number().int().optional(),
  /** La ferme participe à l'un de ces projets */
  projectIds: z.array(z.coerce.number().int()).default([]),
  /** La ferme a au moins un lien de l'un de ces types (triple_performance, video…) */
  linkKinds: z.array(z.enum(linkKinds)).default([]),
  /** La ferme a un lien dont l'URL contient ce texte */
  linkUrl: z.string().trim().optional(),
  /** Renvoyer aussi les liens de chaque ferme (URL, type, titre) */
  withLinks: z.coerce.boolean().default(false),
  /** Ferme localisée dans cette zone de la carte (sud,ouest,nord,est) */
  bbox: bboxSchema.optional(),
  includeInactive: z.coerce.boolean().default(false),
  /** Uniquement les fiches marquées « à vérifier » */
  toReview: z.coerce.boolean().default(false),
  /** Fermes auxquelles il manque une info (page "Ajout d'informations") */
  missing: z.array(z.enum(["address", "gps", "phone", "email", "contact", "description"])).default([]),
  /** Avec `missing` : il manque AU MOINS UNE des infos (par défaut : toutes) */
  missingAny: z.coerce.boolean().default(false),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(50),
});
export type FarmSearch = z.input<typeof farmSearchSchema>;

function buildWhere(f: z.output<typeof farmSearchSchema>): SQL | undefined {
  const conds: (SQL | undefined)[] = [isNull(farms.mergedIntoId)];
  if (!f.includeInactive) conds.push(eq(farms.status, "active"));
  if (f.q) {
    const term = `%${f.q}%`;
    const personMatch = db
      .select({ id: farmContacts.farmId })
      .from(farmContacts)
      .innerJoin(persons, eq(persons.id, farmContacts.personId))
      .where(or(like(persons.lastName, term), like(persons.firstName, term), like(persons.email, term), normalizePhone(f.q) ? eq(persons.phone, normalizePhone(f.q)!) : undefined));
    const phone = normalizePhone(f.q);
    conds.push(
      or(
        like(farms.name, term),
        like(farms.city, term),
        like(farms.description, term),
        like(farms.particularities, term),
        like(farms.equipment, term),
        like(farms.email, term),
        phone ? eq(farms.phone, phone) : undefined,
        inArray(farms.id, personMatch),
        inArray(farms.id, historyMatch("farm", term)),
      ),
    );
  }
  if (f.departments.length) conds.push(inArray(farms.department, f.departments));
  if (f.countries.length) conds.push(inArray(farms.country, f.countries));
  if (f.bbox) conds.push(sql`${farms.lat} between ${f.bbox.south} and ${f.bbox.north} and ${farms.lng} between ${f.bbox.west} and ${f.bbox.east}`);
  if (f.toReview) conds.push(sql`${farms.reviewNote} is not null`);
  if (f.tagIds.length) {
    // La ferme doit avoir TOUS les tags sélectionnés
    const withAllTags = db
      .select({ id: farmTags.farmId })
      .from(farmTags)
      .where(inArray(farmTags.tagId, f.tagIds))
      .groupBy(farmTags.farmId)
      .having(sql`count(distinct ${farmTags.tagId}) = ${f.tagIds.length}`);
    conds.push(inArray(farms.id, withAllTags));
  }
  if (f.structureId) {
    conds.push(inArray(farms.id, db.select({ id: farmStructures.farmId }).from(farmStructures).where(eq(farmStructures.structureId, f.structureId))));
  }
  if (f.projectIds.length) {
    conds.push(inArray(farms.id, db.select({ id: projectFarms.farmId }).from(projectFarms).where(inArray(projectFarms.projectId, f.projectIds))));
  }
  if (f.advisorId) {
    conds.push(inArray(farms.id, db.select({ id: advisorFarms.farmId }).from(advisorFarms).where(eq(advisorFarms.advisorId, f.advisorId))));
  }
  if (f.linkKinds.length) {
    conds.push(inArray(farms.id, db.select({ id: farmLinks.farmId }).from(farmLinks).where(inArray(farmLinks.kind, f.linkKinds))));
  }
  if (f.linkUrl) {
    conds.push(inArray(farms.id, db.select({ id: farmLinks.farmId }).from(farmLinks).where(like(farmLinks.url, `%${f.linkUrl}%`))));
  }
  const missingConds: SQL[] = [];
  for (const m of f.missing) {
    const contactsWith = (col: typeof persons.phone | typeof persons.email) =>
      db
        .select({ id: farmContacts.farmId })
        .from(farmContacts)
        .innerJoin(persons, eq(persons.id, farmContacts.personId))
        .where(sql`${col} is not null and ${col} <> ''`);
    if (m === "address") missingConds.push(sql`(${farms.address} is null or ${farms.address} = '')`);
    if (m === "gps") missingConds.push(sql`${farms.lat} is null`);
    if (m === "description") missingConds.push(sql`(${farms.description} is null or ${farms.description} = '')`);
    // Téléphone / email manquants : ni sur la ferme, ni sur aucun de ses contacts
    if (m === "phone") missingConds.push(sql`(${farms.phone} is null and ${farms.id} not in (${contactsWith(persons.phone)}))`);
    if (m === "email") missingConds.push(sql`(${farms.email} is null and ${farms.id} not in (${contactsWith(persons.email)}))`);
    if (m === "contact") missingConds.push(sql`${farms.id} not in (select farm_id from farm_contacts)`);
  }
  if (missingConds.length) conds.push(f.missingAny ? or(...missingConds) : and(...missingConds));
  return and(...conds);
}

export async function searchFarms(input: FarmSearch) {
  const f = farmSearchSchema.parse(input);
  const where = buildWhere(f);

  const rows = await db
    .select({
      id: farms.id,
      name: farms.name,
      city: farms.city,
      department: farms.department,
      country: farms.country,
      region: farms.region,
      description: farms.description,
      particularities: farms.particularities,
      equipment: farms.equipment,
      lat: farms.lat,
      lng: farms.lng,
      geoPrecision: farms.geoPrecision,
      status: farms.status,
      reviewNote: farms.reviewNote,
    })
    .from(farms)
    .where(where)
    .orderBy(asc(farms.name))
    .limit(f.limit)
    .offset(f.offset);

  const ids = rows.map((r) => r.id);
  const [contactRows, tagRows, projectRows, linkRows, [{ total } = { total: 0 }]] = await Promise.all([
    ids.length
      ? db
          .select({ farmId: farmContacts.farmId, firstName: persons.firstName, lastName: persons.lastName, isPrimary: farmContacts.isPrimary })
          .from(farmContacts)
          .innerJoin(persons, eq(persons.id, farmContacts.personId))
          .where(inArray(farmContacts.farmId, ids))
      : [],
    ids.length
      ? db
          .select({ farmId: farmTags.farmId, id: tags.id, name: tags.name, category: tags.category })
          .from(farmTags)
          .innerJoin(tags, eq(tags.id, farmTags.tagId))
          .where(inArray(farmTags.farmId, ids))
          .orderBy(asc(tags.name))
      : [],
    ids.length
      ? db
          .select({ farmId: projectFarms.farmId, id: projects.id, name: projects.name, note: projectFarms.note })
          .from(projectFarms)
          .innerJoin(projects, eq(projects.id, projectFarms.projectId))
          .where(inArray(projectFarms.farmId, ids))
          .orderBy(asc(projects.name))
      : [],
    ids.length && f.withLinks
      ? db
          .select({ farmId: farmLinks.farmId, id: farmLinks.id, url: farmLinks.url, kind: farmLinks.kind, title: farmLinks.title })
          .from(farmLinks)
          .where(inArray(farmLinks.farmId, ids))
          .orderBy(asc(farmLinks.id))
      : [],
    db.select({ total: sql<number>`count(*)` }).from(farms).where(where),
  ]);
  // Fermes trouvées par un nom d'agriculteur : la raison est déjà visible
  const byContact = new Set(contactRows.filter((c) => f.q && containsTerm([c.firstName, c.lastName], f.q)).map((c) => c.farmId));
  const excerpts = f.q
    ? await matchExcerpts("farm", rows.filter((r) => !byContact.has(r.id)), f.q, {
        visible: (r) => [r.name, r.city, r.description],
        hidden: [
          { label: "Parc matériel", get: (r) => r.equipment },
          { label: "Particularités", get: (r) => r.particularities },
        ],
      })
    : new Map<number, SearchMatch>();

  const items = rows.map(({ particularities: _p, equipment: _e, ...r }) => ({
    ...r,
    /** Pourquoi la ferme correspond, quand ce n'est pas visible (particularités, historique) */
    match: excerpts.get(r.id) ?? null,
    contacts: contactRows
      .filter((c) => c.farmId === r.id)
      .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
      .map((c) => [c.firstName, c.lastName].filter(Boolean).join(" ")),
    ateliers: tagRows.filter((t) => t.farmId === r.id && t.category === "atelier").map((t) => t.name),
    /** Tous les tags (ateliers, cultures, leviers…), pour l'affichage en cartes et le filtrage par clic */
    tags: tagRows.filter((t) => t.farmId === r.id).map(({ id, name, category }) => ({ id, name, category })),
    projects: projectRows.filter((p) => p.farmId === r.id).map(({ id, name, note }) => ({ id, name, note })),
    ...(f.withLinks ? { links: linkRows.filter((l) => l.farmId === r.id).map(({ id, url, kind, title }) => ({ id, url, kind, title })) } : {}),
  }));

  return { items, total: Number(total), nextOffset: f.offset + rows.length < Number(total) ? f.offset + rows.length : null };
}

/** Tous les points géolocalisés correspondant aux critères (pour la carte, indépendamment de la pagination) */
export async function farmPoints(input: FarmSearch, max = 5000) {
  const f = farmSearchSchema.parse(input);
  const rows = await db
    .select({ id: farms.id, name: farms.name, lat: farms.lat, lng: farms.lng, status: farms.status })
    .from(farms)
    .where(and(buildWhere(f), sql`${farms.lat} is not null and ${farms.lng} is not null`))
    .limit(max);
  return rows;
}

/** Facettes : nombre de fermes par tag et par département, pour les critères courants. */
export async function farmFacets(input: FarmSearch) {
  const f = farmSearchSchema.parse(input);
  const where = buildWhere(f);
  const matching = db.select({ id: farms.id }).from(farms).where(where);
  const [tagCounts, deptCounts, projectCounts, countryCounts] = await Promise.all([
    db
      .select({ id: tags.id, name: tags.name, category: tags.category, count: sql<number>`count(*)` })
      .from(farmTags)
      .innerJoin(tags, eq(tags.id, farmTags.tagId))
      .where(inArray(farmTags.farmId, matching))
      .groupBy(tags.id, tags.name, tags.category)
      .orderBy(sql`count(*) desc`),
    db
      .select({ department: farms.department, count: sql<number>`count(*)` })
      .from(farms)
      .where(where)
      .groupBy(farms.department)
      .orderBy(asc(farms.department)),
    db
      .select({ id: projects.id, name: projects.name, count: sql<number>`count(*)` })
      .from(projectFarms)
      .innerJoin(projects, eq(projects.id, projectFarms.projectId))
      .where(inArray(projectFarms.farmId, matching))
      .groupBy(projects.id, projects.name)
      .orderBy(asc(projects.name)),
    db
      .select({ country: farms.country, count: sql<number>`count(*)` })
      .from(farms)
      .where(where)
      .groupBy(farms.country)
      .orderBy(sql`count(*) desc`),
  ]);
  return {
    countries: countryCounts.map((c) => ({ ...c, count: Number(c.count) })),
    tags: Object.fromEntries(tagCategories.map((c) => [c, tagCounts.filter((t) => t.category === c).map((t) => ({ ...t, count: Number(t.count) }))])),
    departments: deptCounts.map((d) => ({ ...d, count: Number(d.count) })),
    projects: projectCounts.map((p) => ({ ...p, count: Number(p.count) })),
  };
}

// ---------------------------------------------------------------------------
// Fiche complète
// ---------------------------------------------------------------------------

export async function getFarm(id: number) {
  const farm = await db.query.farms.findFirst({
    where: eq(farms.id, id),
    with: {
      contacts: { with: { person: true } },
      advisors: { with: { advisor: true } },
      structures: { with: { structure: true } },
      tags: { with: { tag: true } },
      links: true,
      projects: { with: { project: true } },
      sourcePerson: true,
    },
  });
  if (!farm) return null;
  // Aperçus des liens : calculés une fois puis gardés en base ; on complète ceux qui manquent
  const refreshed = await refreshMissingPreviews(farm.links);
  const links = refreshed.length ? await db.select().from(farmLinks).where(eq(farmLinks.farmId, id)).orderBy(asc(farmLinks.id)) : farm.links;
  const history = await listEvents({ type: "farm", id });
  return { ...farm, links, history };
}

// ---------------------------------------------------------------------------
// Création rapide
// ---------------------------------------------------------------------------

/** Date ISO (2025-01-09 ou 2025-01-09T10:00:00Z) — une chaîne pour rester représentable en JSON Schema (MCP) */
export const isoDate = z.union([z.iso.date(), z.iso.datetime({ offset: true })]).describe("Date ISO, ex. 2025-01-09");

/** Département : France seulement (ignoré ailleurs) ; en France, déduit du code postal quand il est donné */
export function departmentFor(country: string | null | undefined, postalCode: string | null | undefined, department: string | null | undefined) {
  if (!isFrance(country)) return null;
  return departmentFromPostalCode(postalCode) ?? department ?? null;
}

export const personInput = z.object({
  /** Personne existante ; sinon elle est créée (ou retrouvée par email/téléphone + nom) */
  id: z.number().int().optional(),
  firstName: z.string().trim().optional(),
  lastName: z.string().trim().min(1),
  phone: z.string().optional(),
  email: z.string().optional(),
  /** Coche « Agriculteur » sur la fiche de la personne (jamais déduit du simple rattachement à une ferme) */
  isFarmer: z.boolean().optional(),
});

export const farmCreateSchema = z.object({
  name: z.string().trim().min(1, "Le nom de la ferme est obligatoire"),
  description: z.string().optional(),
  address: z.string().optional(),
  postalCode: z.string().optional(),
  city: z.string().optional(),
  inseeCode: z.string().optional(),
  country: countryField.optional(),
  /** Hors de France : région, province ou État */
  region: z.string().optional(),
  /** Point GPS ; s'il manque, il est calculé à partir de l'adresse, même partielle (commune, département) */
  lat: z.number().optional(),
  lng: z.number().optional(),
  /** Précision du point fourni (résultat de geocode_address) ; sans valeur, le point est considéré précis */
  geoPrecision: z.enum(geoPrecisions).optional(),
  sizeHa: z.number().optional(),
  uth: z.number().optional(),
  particularities: z.string().optional(),
  /**
   * Parc matériel : texte libre, un matériel par ligne, avec marque, modèle et précisions tels qu'ils sont cités
   * (« Semoir Amazone Condor 12 m à dents, en copropriété »), pour retrouver les fermes ayant un matériel précis.
   */
  equipment: z
    .string()
    .optional()
    .describe(
      "Parc matériel, texte libre : un matériel par ligne, tel qu'il est cité dans la source (marque, modèle, largeur, en propre/CUMA/copropriété), ex. « Semoir Amazone Condor 12 m à dents (copropriété) ». Ne pas ramener à un nom générique.",
    ),
  /** Email / téléphone propres à la ferme (ex. email du GAEC), distincts de ceux des contacts */
  email: z.string().optional(),
  phone: z.string().optional(),
  /** Fiche à vérifier : motif (nom provisoire, adresse approximative, info déduite…) */
  reviewNote: z.string().optional(),
  /** Code département, si on ne connaît pas l'adresse précise (sinon déduit du code postal) */
  department: z.string().regex(/^(\d{2}|2A|2B|97\d)$/).optional(),
  contacts: z.array(personInput).default([]),
  /** Personne grâce à qui on a eu la fiche : existante (id) ou à créer */
  source: personInput.extend({ isAdvisor: z.boolean().default(true) }).optional(),
  /** Petit texte expliquant d'où vient l'info — stocké dans l'historique */
  sourceNote: z.string().optional(),
  /** Date à laquelle l'information a été recueillie (ISO), par défaut maintenant */
  occurredAt: isoDate.optional(),
  /** Tags existants (ids) ou nouveaux (catégorie + nom) */
  tags: z.array(z.union([z.number().int(), z.object({ category: z.enum(tagCategories), name: z.string().trim().min(1) })])).default([]),
  /** Liens : le type est déduit de l'URL s'il n'est pas donné ; titre, description et illustration sont lus sur la page */
  links: z.array(z.object({ url: z.url(), label: z.string().optional(), kind: z.enum(linkKinds).optional() })).default([]),
  structureIds: z.array(z.number().int()).default([]),
  /** Projets existants (ids) ou à créer (noms) */
  projects: z.array(z.union([z.number().int(), z.string().trim().min(1)])).default([]),
});
export type FarmCreate = z.input<typeof farmCreateSchema>;

/** country : pays de la ferme ou de la fiche d'origine (lecture du téléphone, pays d'une personne créée) */
export async function upsertPerson(q: Executor, p: z.output<typeof personInput> & { isAdvisor?: boolean }, authorId: number | null, country: string = DEFAULT_COUNTRY): Promise<number> {
  const existing = p.id ?? (await findSamePerson(p, q, country));
  if (existing) {
    // Rôles ajoutés seulement s'ils sont indiqués explicitement (jamais retirés ici)
    if (p.isAdvisor || p.isFarmer) await q.update(persons).set({ ...(p.isAdvisor ? { isAdvisor: true } : {}), ...(p.isFarmer ? { isFarmer: true } : {}) }).where(eq(persons.id, existing));
    return existing;
  }
  const [res] = await q.insert(persons).values({
    firstName: p.firstName || null,
    lastName: p.lastName,
    phone: normalizePhone(p.phone, country),
    email: normalizeEmail(p.email),
    country,
    isAdvisor: p.isAdvisor ?? false,
    isFarmer: p.isFarmer ?? false,
    createdBy: authorId,
  });
  return res.insertId;
}

export async function upsertTag(t: number | { category: (typeof tagCategories)[number]; name: string }, q: Executor = db): Promise<number> {
  if (typeof t === "number") return t;
  await q.insert(tags).values({ category: t.category, name: t.name }).onDuplicateKeyUpdate({ set: { name: t.name } });
  const [row] = await q.select({ id: tags.id }).from(tags).where(and(eq(tags.category, t.category), eq(tags.name, t.name)));
  return row!.id;
}

/** Liens prêts à enregistrer : type déduit de l'URL et aperçu (cache ou lecture de la page, hors transaction) */

export async function createFarm(input: FarmCreate, ctx: { authorId: number | null; origin?: string }) {
  const data = farmCreateSchema.parse(input);
  const country = data.country ?? DEFAULT_COUNTRY;
  const location = { country, department: departmentFor(country, data.postalCode, data.department), lat: data.lat, lng: data.lng, geoPrecision: data.geoPrecision ?? null };
  // Hors transaction : appel réseau au géocodeur
  Object.assign(location, await completeLocation(null, { ...data, ...location }));
  // Une vidéo présentée par une page Triple Performance de la liste n'est gardée que via cette page
  const { links } = await withoutRedundantVideos("farm", null, await withPreviews(data.links));
  return db.transaction(async (tx) => {
    const sourcePersonId = data.source ? await upsertPerson(tx, data.source, ctx.authorId, country) : null;
    const [res] = await tx.insert(farms).values({
      name: data.name,
      description: data.description,
      address: data.address,
      postalCode: data.postalCode,
      city: data.city,
      inseeCode: data.inseeCode,
      region: isFrance(country) ? null : data.region || null,
      ...location,
      sizeHa: data.sizeHa,
      uth: data.uth,
      particularities: data.particularities,
      equipment: data.equipment,
      email: normalizeEmail(data.email),
      phone: normalizePhone(data.phone, country),
      reviewNote: data.reviewNote || null,
      sourcePersonId,
      createdBy: ctx.authorId,
    });
    const farmId = res.insertId;

    const contactIds: number[] = [];
    for (const [i, c] of data.contacts.entries()) {
      const personId = await upsertPerson(tx, c, ctx.authorId, country);
      contactIds.push(personId);
      await tx.insert(farmContacts).values({ farmId, personId, isPrimary: i === 0 });
    }
    // Contacts sans localisation propre : placés sur la ferme
    await syncPersonLocations(contactIds, tx);
    if (sourcePersonId && data.source?.isAdvisor) {
      await tx.insert(advisorFarms).values({ advisorId: sourcePersonId, farmId }).onDuplicateKeyUpdate({ set: { farmId } });
    }
    for (const t of data.tags) {
      await tx.insert(farmTags).values({ farmId, tagId: await upsertTag(t, tx) }).onDuplicateKeyUpdate({ set: { farmId } });
    }
    if (links.length) await tx.insert(farmLinks).values(links.map((l) => ({ ...l, farmId })));
    await recordLinkPublications({ type: "farm", id: farmId }, links, ctx, tx);
    if (data.structureIds.length) await tx.insert(farmStructures).values(data.structureIds.map((structureId) => ({ farmId, structureId })));
    for (const p of data.projects) {
      await tx.insert(projectFarms).values({ farmId, projectId: await findOrCreateProject(p, tx) }).onDuplicateKeyUpdate({ set: { farmId } });
    }

    await recordEvent({
      subjects: [
        { type: "farm", id: farmId },
        ...contactIds.map((id) => ({ type: "person" as const, id })),
        ...(sourcePersonId ? [{ type: "person" as const, id: sourcePersonId }] : []),
      ],
      kind: "created",
      text: data.sourceNote || null,
      data: { sourcePersonId },
      authorId: ctx.authorId,
      origin: ctx.origin,
      occurredAt: data.occurredAt ? new Date(data.occurredAt) : undefined,
    }, tx);
    return farmId;
  });
}

/** Autocomplétion des vocabulaires (une catégorie, ou toutes si non précisée) */
export async function suggestTags(category: (typeof tagCategories)[number] | undefined, q: string, limit = 20) {
  return db
    .select({ id: tags.id, name: tags.name, category: tags.category })
    .from(tags)
    .where(and(category ? eq(tags.category, category) : undefined, like(tags.name, `%${q}%`)))
    .orderBy(asc(tags.name))
    .limit(limit);
}

/**
 * Retrouve une personne déjà en base : même email ou même téléphone, ET même nom avec un prénom compatible
 * (plusieurs associés d'un GAEC partagent souvent le même email ou téléphone) — voir person-rules.ts.
 */
export async function findSamePerson(
  p: { firstName?: string | null; lastName: string; email?: string | null; phone?: string | null },
  q: Executor = db,
  country: string = DEFAULT_COUNTRY,
): Promise<number | null> {
  const email = normalizeEmail(p.email);
  const phone = normalizePhone(p.phone, country);
  if (!email && !phone) return null;
  const candidates = await q
    .select({ id: persons.id, firstName: persons.firstName, lastName: persons.lastName })
    .from(persons)
    .where(or(email ? eq(persons.email, email) : undefined, phone ? eq(persons.phone, phone) : undefined));
  return candidates.find((c) => isSamePerson(c, p))?.id ?? null;
}

export { projects, structures };

// ---------------------------------------------------------------------------
// Mise à jour (champs simples + ajout de tags), historisée
// ---------------------------------------------------------------------------

/**
 * Département et région cohérents avec le pays lors d'une modification : le département ne vaut qu'en France
 * (déduit du code postal), la région qu'ailleurs. Changer de pays efface le champ qui n'a plus de sens.
 */
export function locationValues(country: string, f: { country?: string; postalCode?: string; department?: string; region?: string }) {
  const out: { department?: string | null; region?: string | null } = {};
  if (!isFrance(country)) {
    if (f.country !== undefined || f.department !== undefined || f.postalCode !== undefined) out.department = null;
  } else {
    if (f.postalCode !== undefined) out.department = departmentFromPostalCode(f.postalCode) ?? (f.department || null);
    if (f.country !== undefined || f.region !== undefined) out.region = null;
  }
  return out;
}

export const farmUpdateSchema = farmCreateSchema
  .pick({ name: true, description: true, address: true, postalCode: true, city: true, inseeCode: true, department: true, country: true, region: true, lat: true, lng: true, geoPrecision: true, sizeHa: true, uth: true, particularities: true, equipment: true, email: true, phone: true })
  .partial()
  .extend({
    // null efface la valeur
    sizeHa: z.number().nullable().optional(),
    uth: z.number().nullable().optional(),
    lat: z.number().nullable().optional(),
    lng: z.number().nullable().optional(),
    geoPrecision: z.enum(geoPrecisions).nullable().optional(),
    status: z.enum(["active", "do_not_contact"]).optional(),
    statusReason: z.string().optional(),
    /** Procédure de contact (texte libre) ; chaîne vide pour l'effacer */
    contactProcedure: z.string().optional(),
    /** Motif de vérification ; chaîne vide pour indiquer que la fiche est vérifiée */
    reviewNote: z.string().optional(),
    addTags: farmCreateSchema.shape.tags.optional(),
    removeTagIds: z.array(z.number().int()).optional(),
    addLinks: farmCreateSchema.shape.links.optional(),
    removeLinkIds: z.array(z.number().int()).optional(),
    addProjects: farmCreateSchema.shape.projects.optional(),
    removeProjectIds: z.array(z.number().int()).optional(),
    /** Commentaire sur la participation de la ferme à un projet (chaîne vide pour l'effacer) */
    projectNotes: z.array(z.object({ projectId: z.number().int(), note: z.string().max(500) })).optional(),
    /** Structures existantes (ids) ou à créer (nom + type) */
    addStructures: z.array(structureRef).optional(),
    removeStructureIds: z.array(z.number().int()).optional(),
  });
export type FarmUpdate = z.input<typeof farmUpdateSchema>;

export async function updateFarm(id: number, input: FarmUpdate, ctx: { authorId: number | null; origin?: string; note?: string }) {
  const { addTags, removeTagIds, addLinks, removeLinkIds, addProjects, removeProjectIds, projectNotes, addStructures, removeStructureIds, ...fields } = farmUpdateSchema.parse(input);
  const [current] = await db.select().from(farms).where(eq(farms.id, id));
  const country = fields.country ?? current?.country ?? DEFAULT_COUNTRY;
  const values = {
    ...emptyToNull(fields),
    ...locationValues(country, fields),
    ...(fields.email !== undefined ? { email: strictEmail(fields.email) } : {}),
    ...(fields.phone !== undefined ? { phone: strictPhone(fields.phone, country) } : {}),
    ...(fields.reviewNote !== undefined ? { reviewNote: fields.reviewNote || null } : {}),
  };
  // Point recalculé si absent ou si l'adresse change (hors transaction : appel réseau au géocodeur)
  if (current) Object.assign(values, await completeLocation(current, values));
  // Vidéo déjà présentée par une page Triple Performance de la fiche : seule la page est gardée
  const { links: newLinks, skipped: skippedLinks, removeIds: redundantVideoIds } = await withoutRedundantVideos("farm", id, await withPreviews(addLinks ?? []));
  const linkIdsToRemove = [...(removeLinkIds ?? []), ...redundantVideoIds];
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(farms).where(eq(farms.id, id));
    if (!before) throw new Error(`Ferme #${id} introuvable`);
    const changes = diff(before, values);
    if (Object.keys(changes).length) await tx.update(farms).set(values).where(eq(farms.id, id));
    // Ferme déplacée : ses contacts placés sur elle suivent
    if (changes.lat || changes.lng) await syncFarmContactsLocation([id], tx);
    const addedTagIds: number[] = [];
    for (const t of addTags ?? []) {
      const tagId = await upsertTag(t, tx);
      addedTagIds.push(tagId);
      await tx.insert(farmTags).values({ farmId: id, tagId }).onDuplicateKeyUpdate({ set: { farmId: id } });
    }
    if (newLinks.length) await tx.insert(farmLinks).values(newLinks.map((l) => ({ ...l, farmId: id })));
    await recordLinkPublications({ type: "farm", id }, newLinks, ctx, tx);
    for (const p of addProjects ?? []) {
      await tx.insert(projectFarms).values({ farmId: id, projectId: await findOrCreateProject(p, tx) }).onDuplicateKeyUpdate({ set: { farmId: id } });
    }
    if (removeTagIds?.length) await tx.delete(farmTags).where(and(eq(farmTags.farmId, id), inArray(farmTags.tagId, removeTagIds)));
    // Liens supprimés : on garde leur URL dans l'historique
    const removedLinks = linkIdsToRemove.length
      ? await tx.select({ url: farmLinks.url, title: farmLinks.title }).from(farmLinks).where(and(eq(farmLinks.farmId, id), inArray(farmLinks.id, linkIdsToRemove)))
      : [];
    if (removedLinks.length) await tx.delete(farmLinks).where(and(eq(farmLinks.farmId, id), inArray(farmLinks.id, linkIdsToRemove)));
    if (removeProjectIds?.length) await tx.delete(projectFarms).where(and(eq(projectFarms.farmId, id), inArray(projectFarms.projectId, removeProjectIds)));
    // Commentaires par projet : seuls ceux qui changent sont enregistrés et tracés
    const changedProjectNotes: { projectId: number; from: string | null; to: string | null }[] = [];
    for (const { projectId, note } of projectNotes ?? []) {
      const [link] = await tx.select({ note: projectFarms.note }).from(projectFarms).where(and(eq(projectFarms.farmId, id), eq(projectFarms.projectId, projectId)));
      if (!link) throw new Error(`La ferme #${id} n'est pas dans le projet #${projectId}`);
      const to = note.trim() || null;
      if (to === link.note) continue;
      await tx.update(projectFarms).set({ note: to }).where(and(eq(projectFarms.farmId, id), eq(projectFarms.projectId, projectId)));
      changedProjectNotes.push({ projectId, from: link.note, to });
    }
    const addedStructureIds: number[] = [];
    for (const st of addStructures ?? []) {
      const structureId = await findOrCreateStructure(st, tx);
      addedStructureIds.push(structureId);
      await tx.insert(farmStructures).values({ farmId: id, structureId }).onDuplicateKeyUpdate({ set: { farmId: id } });
    }
    if (removeStructureIds?.length) await tx.delete(farmStructures).where(and(eq(farmStructures.farmId, id), inArray(farmStructures.structureId, removeStructureIds)));
    const relationsChanged = [addedTagIds, removeTagIds, newLinks, skippedLinks, removedLinks, addProjects, removeProjectIds, changedProjectNotes, addedStructureIds, removeStructureIds].some((l) => l?.length);
    if (Object.keys(changes).length || relationsChanged) {
      await recordEvent(
        {
          // L'événement apparaît aussi dans l'historique des structures rattachées ou détachées, et des projets commentés
          subjects: [
            { type: "farm", id },
            ...[...addedStructureIds, ...(removeStructureIds ?? [])].map((sid) => ({ type: "structure" as const, id: sid })),
            ...changedProjectNotes.map((n) => ({ type: "project" as const, id: n.projectId })),
          ],
          kind: changes.status ? "status_changed" : "updated",
          text: ctx.note ?? null,
          data: {
            changes,
            addedTagIds,
            removedTagIds: removeTagIds ?? [],
            addedLinks: newLinks.map(({ url, title }) => ({ url, title })),
            removedLinks,
            ...(skippedLinks.length ? { skippedLinks: skippedLinks.map(({ url, title }) => ({ url, title })) } : {}),
            addedProjects: addProjects ?? [],
            removedProjectIds: removeProjectIds ?? [],
            ...(changedProjectNotes.length ? { projectNotes: changedProjectNotes } : {}),
            addedStructureIds,
            removedStructureIds: removeStructureIds ?? [],
          },
          authorId: ctx.authorId,
          origin: ctx.origin,
        },
        tx,
      );
    }
    return { changes, addedTagIds, removedTagIds: removeTagIds ?? [] };
  });
}
