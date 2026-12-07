/**
 * Recherche multicritère des personnes (conseillers et agriculteurs), y compris sur les fermes qu'elles connaissent :
 * fermes suivies pour un conseiller, fermes dont elles sont contact pour un agriculteur
 * (« les conseillers qui suivent des fermes en maraîchage dans le 35 »).
 * Liste avec nombre de fermes et date de dernière interaction, facettes avec compteurs.
 */
import { and, asc, eq, inArray, like, or, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { advisorFarms, farmContacts, farms, farmTags, persons, personStructures, personTags, structures, tags } from "@/db/schema";
import { bboxSchema } from "./bbox";
import { normalizePhone } from "./normalize";
import { containsTerm, historyMatch, matchExcerpts, type SearchMatch } from "./text-search";
import { personRoles, ROLE_LABELS, type PersonRole } from "./roles";


export const personSearchSchema = z.object({
  /** Rôles : conseiller et/ou agriculteur (la personne a l'un d'eux) ; vide = toutes les personnes */
  roles: z.array(z.enum(personRoles)).default([]),
  /** Nom, email, téléphone, commune, fonction, présentation, notes ou historique de la personne, ou nom d'une de ses structures */
  q: z.string().trim().optional(),
  /** Thématiques de la personne (elle doit les avoir toutes) */
  tagIds: z.array(z.coerce.number().int()).default([]),
  /** Structures (la personne appartient à l'une d'elles) */
  structureIds: z.array(z.coerce.number().int()).default([]),
  /** Département de la personne OU d'une de ses fermes (suivie ou dont elle est contact) */
  departments: z.array(z.string()).default([]),
  /** Pays (codes ISO) de la personne */
  countries: z.array(z.string()).default([]),
  /** Suit (ou est contact d')au moins une ferme ayant tous ces tags (ateliers, cultures, leviers…) */
  farmTagIds: z.array(z.coerce.number().int()).default([]),
  /** Personne localisée dans cette zone de la carte (sud,ouest,nord,est) */
  bbox: bboxSchema.optional(),
  includeInactive: z.coerce.boolean().default(false),
  toReview: z.coerce.boolean().default(false),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(50),
});
export type PersonSearch = z.input<typeof personSearchSchema>;
type Filters = z.output<typeof personSearchSchema>;

/** Fermes liées à la personne : suivies (conseiller) ou dont elle est contact (agriculteur) */
function linkedFarmPersons(farmIds: SQLWrapper) {
  return or(
    inArray(persons.id, db.select({ id: advisorFarms.advisorId }).from(advisorFarms).where(inArray(advisorFarms.farmId, farmIds))),
    inArray(persons.id, db.select({ id: farmContacts.personId }).from(farmContacts).where(inArray(farmContacts.farmId, farmIds))),
  );
}

function roleCondition(roles: PersonRole[]): SQL | undefined {
  if (!roles.length) return undefined;
  return or(...roles.map((r) => eq(r === "advisor" ? persons.isAdvisor : persons.isFarmer, true)));
}

function buildWhere(f: Filters, { ignoreRoles = false } = {}): SQL | undefined {
  const conds: (SQL | undefined)[] = [ignoreRoles ? undefined : roleCondition(f.roles)];
  if (!f.includeInactive) conds.push(eq(persons.status, "active"));
  if (f.toReview) conds.push(sql`${persons.reviewNote} is not null`);
  if (f.q) {
    const term = `%${f.q}%`;
    const phone = normalizePhone(f.q);
    const inStructure = db
      .select({ id: personStructures.personId })
      .from(personStructures)
      .innerJoin(structures, eq(structures.id, personStructures.structureId))
      .where(like(structures.name, term));
    conds.push(
      or(
        like(persons.lastName, term),
        like(persons.firstName, term),
        like(sql`concat_ws(' ', ${persons.firstName}, ${persons.lastName})`, term),
        like(persons.email, term),
        like(persons.city, term),
        like(persons.jobTitle, term),
        like(persons.description, term),
        like(persons.notes, term),
        phone ? eq(persons.phone, phone) : undefined,
        inArray(persons.id, inStructure),
        inArray(persons.id, historyMatch("person", term)),
      ),
    );
  }
  if (f.tagIds.length) {
    const withAll = db
      .select({ id: personTags.personId })
      .from(personTags)
      .where(inArray(personTags.tagId, f.tagIds))
      .groupBy(personTags.personId)
      .having(sql`count(distinct ${personTags.tagId}) = ${f.tagIds.length}`);
    conds.push(inArray(persons.id, withAll));
  }
  if (f.structureIds.length) {
    conds.push(inArray(persons.id, db.select({ id: personStructures.personId }).from(personStructures).where(inArray(personStructures.structureId, f.structureIds))));
  }
  if (f.departments.length) {
    const farmsIn = db.select({ id: farms.id }).from(farms).where(inArray(farms.department, f.departments));
    conds.push(or(inArray(persons.department, f.departments), linkedFarmPersons(farmsIn)));
  }
  if (f.countries.length) conds.push(inArray(persons.country, f.countries));
  if (f.bbox) conds.push(sql`${persons.lat} between ${f.bbox.south} and ${f.bbox.north} and ${persons.lng} between ${f.bbox.west} and ${f.bbox.east}`);
  if (f.farmTagIds.length) {
    // La personne suit (ou est contact d')au moins UNE ferme qui a TOUS les tags demandés
    const farmsWithAll = db
      .select({ id: farmTags.farmId })
      .from(farmTags)
      .where(inArray(farmTags.tagId, f.farmTagIds))
      .groupBy(farmTags.farmId)
      .having(sql`count(distinct ${farmTags.tagId}) = ${f.farmTagIds.length}`);
    conds.push(linkedFarmPersons(farmsWithAll));
  }
  return and(...conds);
}

/** Date de la dernière interaction enregistrée avec la personne. `persons.id` écrit en toutes lettres : `${persons.id}`
 * sortirait sans nom de table (`id`) et serait pris pour une colonne de la sous-requête. */
const lastInteraction = sql<string | null>`(
  select max(e.occurred_at) from history_subjects s join history_events e on e.id = s.event_id
  where s.subject_type = 'person' and s.subject_id = persons.id
)`;
/** Fermes suivies en tant que conseiller */
const farmCount = sql<number>`(select count(*) from advisor_farms af where af.advisor_id = persons.id)`;
/** Fermes dont la personne est contact (ses fermes, en tant qu'agriculteur) */
const contactFarmCount = sql<number>`(select count(*) from farm_contacts fc join farms f on f.id = fc.farm_id where fc.person_id = persons.id and f.merged_into_id is null)`;

export async function searchPersons(input: PersonSearch) {
  const f = personSearchSchema.parse(input);
  const where = buildWhere(f);
  const rows = await db
    .select({
      id: persons.id,
      firstName: persons.firstName,
      lastName: persons.lastName,
      phone: persons.phone,
      email: persons.email,
      city: persons.city,
      department: persons.department,
      country: persons.country,
      region: persons.region,
      lat: persons.lat,
      lng: persons.lng,
      geoPrecision: persons.geoPrecision,
      status: persons.status,
      reviewNote: persons.reviewNote,
      isAdvisor: persons.isAdvisor,
      isFarmer: persons.isFarmer,
      jobTitle: persons.jobTitle,
      description: persons.description,
      notes: persons.notes,
      farmCount,
      contactFarmCount,
      lastInteraction,
    })
    .from(persons)
    .where(where)
    .orderBy(asc(persons.lastName), asc(persons.firstName))
    .limit(f.limit)
    .offset(f.offset);
  const ids = rows.map((r) => r.id);
  const [structureRows, tagRows, [{ total } = { total: 0 }]] = await Promise.all([
    ids.length
      ? db
          .select({ personId: personStructures.personId, id: structures.id, name: structures.name })
          .from(personStructures)
          .innerJoin(structures, eq(structures.id, personStructures.structureId))
          .where(inArray(personStructures.personId, ids))
      : [],
    ids.length
      ? db
          .select({ personId: personTags.personId, id: tags.id, name: tags.name })
          .from(personTags)
          .innerJoin(tags, eq(tags.id, personTags.tagId))
          .where(inArray(personTags.personId, ids))
          .orderBy(asc(tags.name))
      : [],
    db.select({ total: sql<number>`count(*)` }).from(persons).where(where),
  ]);
  const excerpts = f.q
    ? await matchExcerpts("person", rows, f.q, {
        visible: (r) => [r.firstName, r.lastName, `${r.firstName ?? ""} ${r.lastName}`, r.email, r.city, ...structureRows.filter((x) => x.personId === r.id).map((x) => x.name)],
        hidden: [
          { label: "Fonction", get: (r) => r.jobTitle },
          { label: "Présentation", get: (r) => r.description },
          { label: "Notes", get: (r) => r.notes },
        ],
      })
    : new Map<number, SearchMatch>();
  const items = rows.map(({ jobTitle: _j, description: _d, notes: _n, ...r }) => ({
    ...r,
    /** Pourquoi la personne correspond, quand ce n'est pas visible (fonction, présentation, notes, historique) */
    match: excerpts.get(r.id) ?? null,
    farmCount: Number(r.farmCount),
    contactFarmCount: Number(r.contactFarmCount),
    lastInteraction: r.lastInteraction ? new Date(r.lastInteraction).toISOString() : null,
    structures: structureRows.filter((s) => s.personId === r.id).map(({ id, name }) => ({ id, name })),
    /** Thématiques de la personne */
    tags: tagRows.filter((t) => t.personId === r.id).map(({ id, name }) => ({ id, name })),
  }));
  return { items, total: Number(total), nextOffset: f.offset + rows.length < Number(total) ? f.offset + rows.length : null };
}

/** Points de toutes les personnes localisées correspondant aux critères (pour la carte) */
export async function personPoints(input: PersonSearch, max = 5000) {
  const f = personSearchSchema.parse(input);
  return db
    .select({ id: persons.id, firstName: persons.firstName, lastName: persons.lastName, lat: persons.lat, lng: persons.lng, isAdvisor: persons.isAdvisor })
    .from(persons)
    .where(and(buildWhere(f), sql`${persons.lat} is not null and ${persons.lng} is not null`))
    .limit(max);
}

/** Facettes : rôles, thématiques, structures et départements des personnes correspondant aux critères */
export async function personFacets(input: PersonSearch) {
  const f = personSearchSchema.parse(input);
  const matching = db.select({ id: persons.id }).from(persons).where(buildWhere(f));
  // Rôles comptés sans le filtre de rôle (pour voir ce qu'on obtiendrait en cochant l'autre)
  const otherCriteria = buildWhere(f, { ignoreRoles: true });
  const [tagCounts, structureCounts, deptCounts, countryCounts, [roleCounts]] = await Promise.all([
    db
      .select({ id: tags.id, name: tags.name, category: tags.category, count: sql<number>`count(*)` })
      .from(personTags)
      .innerJoin(tags, eq(tags.id, personTags.tagId))
      .where(inArray(personTags.personId, matching))
      .groupBy(tags.id, tags.name, tags.category)
      .orderBy(sql`count(*) desc`),
    db
      .select({ id: structures.id, name: structures.name, count: sql<number>`count(*)` })
      .from(personStructures)
      .innerJoin(structures, eq(structures.id, personStructures.structureId))
      .where(inArray(personStructures.personId, matching))
      .groupBy(structures.id, structures.name)
      .orderBy(sql`count(*) desc`),
    db
      .select({ department: persons.department, count: sql<number>`count(*)` })
      .from(persons)
      .where(and(inArray(persons.id, matching), sql`${persons.department} is not null`))
      .groupBy(persons.department)
      .orderBy(asc(persons.department)),
    db
      .select({ country: persons.country, count: sql<number>`count(*)` })
      .from(persons)
      .where(inArray(persons.id, matching))
      .groupBy(persons.country)
      .orderBy(sql`count(*) desc`),
    db
      .select({ advisor: sql<number>`coalesce(sum(${persons.isAdvisor}), 0)`, farmer: sql<number>`coalesce(sum(${persons.isFarmer}), 0)` })
      .from(persons)
      .where(otherCriteria),
  ]);
  const roles = personRoles.map((key) => ({ key, label: ROLE_LABELS[key], count: Number(roleCounts?.[key] ?? 0) }));
  const n = <T extends { count: number }>(l: T[]) => l.map((x) => ({ ...x, count: Number(x.count) }));
  return { roles, tags: n(tagCounts), structures: n(structureCounts), departments: n(deptCounts), countries: n(countryCounts) };
}
