/**
 * Recherche multicritère des conseillers, y compris sur les fermes qu'ils connaissent
 * (« les conseillers qui suivent des fermes en maraîchage dans le 35 »).
 * Liste avec nombre d'agriculteurs suivis et date de dernière interaction, facettes avec compteurs.
 */
import { and, asc, eq, inArray, like, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { advisorFarms, farms, farmTags, persons, personStructures, personTags, structures, tags } from "@/db/schema";
import { normalizePhone } from "./normalize";

export const advisorSearchSchema = z.object({
  /** Nom, email, téléphone du conseiller, ou nom d'une de ses structures */
  q: z.string().trim().optional(),
  /** Thématiques du conseiller (il doit les avoir toutes) */
  tagIds: z.array(z.coerce.number().int()).default([]),
  /** Structures (le conseiller appartient à l'une d'elles) */
  structureIds: z.array(z.coerce.number().int()).default([]),
  /** Département du conseiller OU d'une ferme qu'il suit */
  departments: z.array(z.string()).default([]),
  /** Suit au moins une ferme ayant tous ces tags (ateliers, cultures, leviers…) */
  farmTagIds: z.array(z.coerce.number().int()).default([]),
  includeInactive: z.coerce.boolean().default(false),
  toReview: z.coerce.boolean().default(false),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(50),
});
export type AdvisorSearch = z.input<typeof advisorSearchSchema>;

function buildWhere(f: z.output<typeof advisorSearchSchema>): SQL | undefined {
  const conds: (SQL | undefined)[] = [eq(persons.isAdvisor, true)];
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
        phone ? eq(persons.phone, phone) : undefined,
        inArray(persons.id, inStructure),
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
    const followsFarmIn = db
      .select({ id: advisorFarms.advisorId })
      .from(advisorFarms)
      .innerJoin(farms, eq(farms.id, advisorFarms.farmId))
      .where(inArray(farms.department, f.departments));
    conds.push(or(inArray(persons.department, f.departments), inArray(persons.id, followsFarmIn)));
  }
  if (f.farmTagIds.length) {
    // Le conseiller suit au moins UNE ferme qui a TOUS les tags demandés
    const farmsWithAll = db
      .select({ id: farmTags.farmId })
      .from(farmTags)
      .where(inArray(farmTags.tagId, f.farmTagIds))
      .groupBy(farmTags.farmId)
      .having(sql`count(distinct ${farmTags.tagId}) = ${f.farmTagIds.length}`);
    conds.push(inArray(persons.id, db.select({ id: advisorFarms.advisorId }).from(advisorFarms).where(inArray(advisorFarms.farmId, farmsWithAll))));
  }
  return and(...conds);
}

/** Date de la dernière interaction enregistrée avec la personne */
const lastInteraction = sql<string | null>`(
  select max(e.occurred_at) from history_subjects s join history_events e on e.id = s.event_id
  where s.subject_type = 'person' and s.subject_id = ${persons.id}
)`;
const farmCount = sql<number>`(select count(*) from advisor_farms af where af.advisor_id = ${persons.id})`;

export async function searchAdvisors(input: AdvisorSearch) {
  const f = advisorSearchSchema.parse(input);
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
      lat: persons.lat,
      lng: persons.lng,
      status: persons.status,
      reviewNote: persons.reviewNote,
      farmCount,
      lastInteraction,
    })
    .from(persons)
    .where(where)
    .orderBy(asc(persons.lastName), asc(persons.firstName))
    .limit(f.limit)
    .offset(f.offset);
  const ids = rows.map((r) => r.id);
  const [structureRows, [{ total } = { total: 0 }]] = await Promise.all([
    ids.length
      ? db
          .select({ personId: personStructures.personId, id: structures.id, name: structures.name })
          .from(personStructures)
          .innerJoin(structures, eq(structures.id, personStructures.structureId))
          .where(inArray(personStructures.personId, ids))
      : [],
    db.select({ total: sql<number>`count(*)` }).from(persons).where(where),
  ]);
  const items = rows.map((r) => ({
    ...r,
    farmCount: Number(r.farmCount),
    lastInteraction: r.lastInteraction ? new Date(r.lastInteraction).toISOString() : null,
    structures: structureRows.filter((s) => s.personId === r.id).map(({ id, name }) => ({ id, name })),
  }));
  return { items, total: Number(total), nextOffset: f.offset + rows.length < Number(total) ? f.offset + rows.length : null };
}

/** Points de tous les conseillers localisés correspondant aux critères (pour la carte) */
export async function advisorPoints(input: AdvisorSearch, max = 5000) {
  const f = advisorSearchSchema.parse(input);
  return db
    .select({ id: persons.id, firstName: persons.firstName, lastName: persons.lastName, lat: persons.lat, lng: persons.lng })
    .from(persons)
    .where(and(buildWhere(f), sql`${persons.lat} is not null and ${persons.lng} is not null`))
    .limit(max);
}

/** Facettes : thématiques, structures et départements des conseillers correspondant aux critères */
export async function advisorFacets(input: AdvisorSearch) {
  const f = advisorSearchSchema.parse(input);
  const matching = db.select({ id: persons.id }).from(persons).where(buildWhere(f));
  const [tagCounts, structureCounts, deptCounts] = await Promise.all([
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
  ]);
  const n = <T extends { count: number }>(l: T[]) => l.map((x) => ({ ...x, count: Number(x.count) }));
  return { tags: n(tagCounts), structures: n(structureCounts), departments: n(deptCounts) };
}
