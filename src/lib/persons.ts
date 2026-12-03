/**
 * Service "personnes" : agriculteurs et conseillers (même table, un conseiller peut être agriculteur).
 */
import { and, asc, eq, inArray, like, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { advisorFarms, farmContacts, farms, persons, personStructures, personTags, projectPersons, tags } from "@/db/schema";
import { farmCreateSchema, findSamePerson, isoDate, personInput, upsertPerson, upsertTag } from "./farms";
import { diff, listEvents, recordEvent } from "./history";
import { departmentFromPostalCode, emptyToNull, normalizePhone, strictEmail, strictPhone } from "./normalize";
import { findOrCreateProject } from "./projects";
import { findOrCreateStructure, structureRef } from "./structures";

type Ctx = { authorId: number | null; origin?: string };

export async function searchPersons(opts: { q?: string; isAdvisor?: boolean; tagIds?: number[]; departments?: string[]; toReview?: boolean; limit?: number }) {
  const conds = [];
  if (opts.tagIds?.length) {
    const withAll = db
      .select({ id: personTags.personId })
      .from(personTags)
      .where(inArray(personTags.tagId, opts.tagIds))
      .groupBy(personTags.personId)
      .having(sql`count(distinct ${personTags.tagId}) = ${opts.tagIds.length}`);
    conds.push(inArray(persons.id, withAll));
  }
  if (opts.departments?.length) conds.push(inArray(persons.department, opts.departments));
  if (opts.toReview) conds.push(sql`${persons.reviewNote} is not null`);
  if (opts.q) {
    const term = `%${opts.q}%`;
    const phone = normalizePhone(opts.q);
    conds.push(
      or(
        like(persons.lastName, term),
        like(persons.firstName, term),
        like(persons.email, term),
        like(sql`concat_ws(' ', ${persons.firstName}, ${persons.lastName})`, term),
        phone ? eq(persons.phone, phone) : undefined,
      ),
    );
  }
  if (opts.isAdvisor !== undefined) conds.push(eq(persons.isAdvisor, opts.isAdvisor));
  const rows = await db
    .select()
    .from(persons)
    .where(and(...conds))
    .orderBy(asc(persons.lastName))
    .limit(opts.limit ?? 50);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [asContact, asAdvisor, tagRows] = await Promise.all([
    db.select({ personId: farmContacts.personId, farmId: farms.id, name: farms.name }).from(farmContacts).innerJoin(farms, eq(farms.id, farmContacts.farmId)).where(inArray(farmContacts.personId, ids)),
    db.select({ personId: advisorFarms.advisorId, farmId: farms.id, name: farms.name }).from(advisorFarms).innerJoin(farms, eq(farms.id, advisorFarms.farmId)).where(inArray(advisorFarms.advisorId, ids)),
    db.select({ personId: personTags.personId, id: tags.id, name: tags.name, category: tags.category }).from(personTags).innerJoin(tags, eq(tags.id, personTags.tagId)).where(inArray(personTags.personId, ids)),
  ]);
  return rows.map((r) => ({
    ...r,
    farms: asContact.filter((f) => f.personId === r.id).map(({ farmId, name }) => ({ id: farmId, name })),
    advisedFarms: asAdvisor.filter((f) => f.personId === r.id).map(({ farmId, name }) => ({ id: farmId, name })),
    tags: tagRows.filter((t) => t.personId === r.id).map(({ id, name, category }) => ({ id, name, category })),
  }));
}

export async function getPerson(id: number) {
  const person = await db.query.persons.findFirst({
    where: eq(persons.id, id),
    with: {
      tags: { with: { tag: true } },
      farms: { with: { farm: true } },
      advisedFarms: { with: { farm: true } },
      structures: { with: { structure: true } },
      projects: { with: { project: true } },
    },
  });
  if (!person) return null;
  return {
    ...person,
    // Les fermes fusionnées ne sont plus affichées (leurs liens ont été reportés sur la ferme cible)
    farms: person.farms.filter((f) => !f.farm.mergedIntoId),
    advisedFarms: person.advisedFarms.filter((f) => !f.farm.mergedIntoId),
    history: await listEvents({ type: "person", id }),
  };
}

export const personCreateSchema = personInput.omit({ id: true }).extend({
  isAdvisor: z.boolean().default(false),
  jobTitle: z.string().optional(),
  notes: z.string().optional(),
  /** Localisation (ville, code postal, département, point GPS via geocode_address) */
  city: z.string().optional(),
  postalCode: z.string().optional(),
  department: farmCreateSchema.shape.department,
  lat: z.number().optional(),
  lng: z.number().optional(),
  reviewNote: z.string().optional(),
  /** Thématiques : tags existants (ids) ou nouveaux (catégorie + nom), même vocabulaire que les fermes */
  tags: farmCreateSchema.shape.tags,
  /** Structures existantes (ids) ou à créer (nom + type) */
  structures: z.array(structureRef).default([]),
  projects: z.array(z.union([z.number().int(), z.string().trim().min(1)])).default([]),
  sourceNote: z.string().optional(),
  occurredAt: isoDate.optional(),
});


/** Crée une personne, ou complète celle qui existe déjà (même email/téléphone et même nom). */
export async function createPerson(input: z.input<typeof personCreateSchema>, ctx: Ctx) {
  const data = personCreateSchema.parse(input);
  const existing = await findSamePerson(data);
  const id = existing ?? (await upsertPerson(db, data, ctx.authorId));
  // Complète la fiche (sans écraser l'existant par du vide)
  const location = data.postalCode ? { department: departmentFromPostalCode(data.postalCode) ?? data.department } : data.department ? { department: data.department } : {};
  const extra = Object.fromEntries(
    Object.entries({
      isAdvisor: data.isAdvisor || undefined,
      jobTitle: data.jobTitle,
      notes: data.notes,
      city: data.city,
      postalCode: data.postalCode,
      lat: data.lat,
      lng: data.lng,
      reviewNote: data.reviewNote,
      ...location,
    }).filter(([, v]) => v !== undefined && v !== ""),
  );
  if (Object.keys(extra).length) await db.update(persons).set(extra).where(eq(persons.id, id));
  for (const t of data.tags) {
    await db.insert(personTags).values({ personId: id, tagId: await upsertTag(t) }).onDuplicateKeyUpdate({ set: { personId: id } });
  }
  for (const s of data.structures) {
    await db.insert(personStructures).values({ personId: id, structureId: await findOrCreateStructure(s) }).onDuplicateKeyUpdate({ set: { personId: id } });
  }
  for (const p of data.projects) {
    await db.insert(projectPersons).values({ personId: id, projectId: await findOrCreateProject(p) }).onDuplicateKeyUpdate({ set: { personId: id } });
  }
  if (!existing) {
    await recordEvent({ subjects: [{ type: "person", id }], kind: "created", text: data.sourceNote || null, ...ctx, occurredAt: data.occurredAt ? new Date(data.occurredAt) : undefined });
  }
  return { id, existing: Boolean(existing) };
}

export const personUpdateSchema = z.object({
  firstName: z.string().optional(),
  lastName: z.string().min(1, "Le nom est obligatoire").optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
  jobTitle: z.string().optional(),
  notes: z.string().optional(),
  isAdvisor: z.boolean().optional(),
  status: z.enum(["active", "do_not_contact"]).optional(),
  statusReason: z.string().optional(),
  hubspotOptIn: z.boolean().optional(),
  city: z.string().optional(),
  postalCode: z.string().optional(),
  department: farmCreateSchema.shape.department,
  // null efface la valeur
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
  /** Motif de vérification ; chaîne vide pour indiquer que la fiche est vérifiée */
  reviewNote: z.string().optional(),
  addTags: farmCreateSchema.shape.tags.optional(),
  removeTagIds: z.array(z.number().int()).optional(),
  /** Structures existantes (ids) ou à créer (nom + type) */
  addStructures: z.array(structureRef).optional(),
  removeStructureIds: z.array(z.number().int()).optional(),
  addProjects: z.array(z.union([z.number().int(), z.string().trim().min(1)])).optional(),
  removeProjectIds: z.array(z.number().int()).optional(),
});

export async function updatePerson(id: number, input: z.input<typeof personUpdateSchema>, ctx: Ctx & { note?: string }) {
  const { addTags, removeTagIds, addStructures, removeStructureIds, addProjects, removeProjectIds, ...data } = personUpdateSchema.parse(input);
  const values = {
    ...emptyToNull(data),
    ...(data.postalCode !== undefined ? { department: departmentFromPostalCode(data.postalCode) ?? data.department } : {}),
    ...(data.reviewNote !== undefined ? { reviewNote: data.reviewNote || null } : {}),
    ...(data.phone !== undefined ? { phone: strictPhone(data.phone) } : {}),
    ...(data.email !== undefined ? { email: strictEmail(data.email) } : {}),
  };
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(persons).where(eq(persons.id, id));
    if (!before) throw new Error(`Personne #${id} introuvable`);
    const changes = diff(before, values);
    if (Object.keys(changes).length) await tx.update(persons).set(values).where(eq(persons.id, id));

    const addedTagIds: number[] = [];
    for (const t of addTags ?? []) {
      const tagId = await upsertTag(t, tx);
      addedTagIds.push(tagId);
      await tx.insert(personTags).values({ personId: id, tagId }).onDuplicateKeyUpdate({ set: { personId: id } });
    }
    if (removeTagIds?.length) await tx.delete(personTags).where(and(eq(personTags.personId, id), inArray(personTags.tagId, removeTagIds)));

    const addedStructureIds: number[] = [];
    for (const st of addStructures ?? []) {
      const structureId = await findOrCreateStructure(st, tx);
      addedStructureIds.push(structureId);
      await tx.insert(personStructures).values({ personId: id, structureId }).onDuplicateKeyUpdate({ set: { personId: id } });
    }
    if (removeStructureIds?.length) {
      await tx.delete(personStructures).where(and(eq(personStructures.personId, id), inArray(personStructures.structureId, removeStructureIds)));
    }
    const addedProjectIds: number[] = [];
    for (const p of addProjects ?? []) {
      const projectId = await findOrCreateProject(p, tx);
      addedProjectIds.push(projectId);
      await tx.insert(projectPersons).values({ personId: id, projectId }).onDuplicateKeyUpdate({ set: { personId: id } });
    }
    if (removeProjectIds?.length) await tx.delete(projectPersons).where(and(eq(projectPersons.personId, id), inArray(projectPersons.projectId, removeProjectIds)));

    const relationsChanged = [addedTagIds, removeTagIds, addedStructureIds, removeStructureIds, addedProjectIds, removeProjectIds].some((l) => l?.length);
    if (Object.keys(changes).length || relationsChanged) {
      await recordEvent(
        {
          // L'événement apparaît aussi dans l'historique des structures concernées
          subjects: [
            { type: "person", id },
            ...[...addedStructureIds, ...(removeStructureIds ?? [])].map((sid) => ({ type: "structure" as const, id: sid })),
          ],
          kind: changes.status ? "status_changed" : "updated",
          text: ctx.note ?? null,
          data: {
            changes,
            addedTagIds,
            removedTagIds: removeTagIds ?? [],
            addedStructureIds,
            removedStructureIds: removeStructureIds ?? [],
            addedProjectIds,
            removedProjectIds: removeProjectIds ?? [],
          },
          ...ctx,
        },
        tx,
      );
    }
    return { changes, addedTagIds, removedTagIds: removeTagIds ?? [], addedStructureIds, removedStructureIds: removeStructureIds ?? [], addedProjectIds, removedProjectIds: removeProjectIds ?? [] };
  });
}

/** Lie une personne à une ferme, comme contact (agriculteur) ou comme conseiller en lien. */
export async function linkPersonToFarm(opts: { personId: number; farmId: number; as: "contact" | "advisor"; role?: string; note?: string }, ctx: Ctx) {
  if (opts.as === "contact") {
    // Lien déjà existant : on ne met à jour le rôle que s'il est fourni (sinon mise à jour neutre)
    await db
      .insert(farmContacts)
      .values({ farmId: opts.farmId, personId: opts.personId, role: opts.role })
      .onDuplicateKeyUpdate({ set: opts.role !== undefined ? { role: opts.role } : { farmId: opts.farmId } });
  } else {
    await db
      .insert(advisorFarms)
      .values({ advisorId: opts.personId, farmId: opts.farmId, note: opts.note })
      .onDuplicateKeyUpdate({ set: opts.note !== undefined ? { note: opts.note } : { farmId: opts.farmId } });
    await db.update(persons).set({ isAdvisor: true }).where(eq(persons.id, opts.personId));
  }
  await recordEvent({
    subjects: [{ type: "farm", id: opts.farmId }, { type: "person", id: opts.personId }],
    kind: "updated",
    text: opts.note ?? null,
    data: { link: opts.as, role: opts.role },
    ...ctx,
  });
}

/** Retire le lien entre une personne et une ferme (la personne n'est pas supprimée). */
export async function unlinkPersonFromFarm(opts: { personId: number; farmId: number; as: "contact" | "advisor"; note?: string }, ctx: Ctx) {
  if (opts.as === "contact") {
    await db.delete(farmContacts).where(and(eq(farmContacts.farmId, opts.farmId), eq(farmContacts.personId, opts.personId)));
  } else {
    await db.delete(advisorFarms).where(and(eq(advisorFarms.farmId, opts.farmId), eq(advisorFarms.advisorId, opts.personId)));
  }
  await recordEvent({
    subjects: [{ type: "farm", id: opts.farmId }, { type: "person", id: opts.personId }],
    kind: "updated",
    text: opts.note ?? null,
    data: { unlink: opts.as },
    ...ctx,
  });
}
