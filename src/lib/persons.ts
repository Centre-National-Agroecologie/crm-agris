/**
 * Service "personnes" : agriculteurs et conseillers (même table, un conseiller peut être agriculteur).
 */
import { and, asc, eq, inArray, like, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { advisorFarms, farmContacts, farms, persons, personStructures, projectPersons, structures, structureTypes } from "@/db/schema";
import { findSamePerson, isoDate, personInput, upsertPerson } from "./farms";
import { diff, listEvents, recordEvent } from "./history";
import { normalizeEmail, normalizePhone } from "./normalize";
import { findOrCreateProject } from "./projects";

type Ctx = { authorId: number | null; origin?: string };

export async function searchPersons(opts: { q?: string; isAdvisor?: boolean; limit?: number }) {
  const conds = [];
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
  const [asContact, asAdvisor] = await Promise.all([
    db.select({ personId: farmContacts.personId, farmId: farms.id, name: farms.name }).from(farmContacts).innerJoin(farms, eq(farms.id, farmContacts.farmId)).where(inArray(farmContacts.personId, ids)),
    db.select({ personId: advisorFarms.advisorId, farmId: farms.id, name: farms.name }).from(advisorFarms).innerJoin(farms, eq(farms.id, advisorFarms.farmId)).where(inArray(advisorFarms.advisorId, ids)),
  ]);
  return rows.map((r) => ({
    ...r,
    farms: asContact.filter((f) => f.personId === r.id).map(({ farmId, name }) => ({ id: farmId, name })),
    advisedFarms: asAdvisor.filter((f) => f.personId === r.id).map(({ farmId, name }) => ({ id: farmId, name })),
  }));
}

export async function getPerson(id: number) {
  const person = await db.query.persons.findFirst({
    where: eq(persons.id, id),
    with: {
      farms: { with: { farm: true } },
      advisedFarms: { with: { farm: true } },
      structures: { with: { structure: true } },
      projects: { with: { project: true } },
    },
  });
  if (!person) return null;
  return { ...person, history: await listEvents({ type: "person", id }) };
}

export const personCreateSchema = personInput.omit({ id: true }).extend({
  isAdvisor: z.boolean().default(false),
  jobTitle: z.string().optional(),
  notes: z.string().optional(),
  /** Structures existantes (ids) ou à créer (nom + type) */
  structures: z.array(z.union([z.number().int(), z.object({ name: z.string().trim().min(1), type: z.enum(structureTypes).default("autre") })])).default([]),
  projects: z.array(z.union([z.number().int(), z.string().trim().min(1)])).default([]),
  sourceNote: z.string().optional(),
  occurredAt: isoDate.optional(),
});

async function findOrCreateStructure(s: number | { name: string; type: (typeof structureTypes)[number] }) {
  if (typeof s === "number") return s;
  await db.insert(structures).values(s).onDuplicateKeyUpdate({ set: { name: s.name } });
  const [row] = await db.select({ id: structures.id }).from(structures).where(eq(structures.name, s.name));
  return row!.id;
}

/** Crée une personne, ou complète celle qui existe déjà (même email/téléphone et même nom). */
export async function createPerson(input: z.input<typeof personCreateSchema>, ctx: Ctx) {
  const data = personCreateSchema.parse(input);
  const existing = await findSamePerson(data);
  const id = existing ?? (await upsertPerson(db, data, ctx.authorId));
  const extra = { ...(data.isAdvisor ? { isAdvisor: true } : {}), ...(data.jobTitle ? { jobTitle: data.jobTitle } : {}), ...(data.notes ? { notes: data.notes } : {}) };
  if (Object.keys(extra).length) await db.update(persons).set(extra).where(eq(persons.id, id));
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
  lastName: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
  jobTitle: z.string().optional(),
  notes: z.string().optional(),
  isAdvisor: z.boolean().optional(),
  status: z.enum(["active", "do_not_contact"]).optional(),
  statusReason: z.string().optional(),
  hubspotOptIn: z.boolean().optional(),
});

export async function updatePerson(id: number, input: z.input<typeof personUpdateSchema>, ctx: Ctx & { note?: string }) {
  const data = personUpdateSchema.parse(input);
  const values = {
    ...data,
    ...(data.phone !== undefined ? { phone: normalizePhone(data.phone) } : {}),
    ...(data.email !== undefined ? { email: normalizeEmail(data.email) } : {}),
  };
  const [before] = await db.select().from(persons).where(eq(persons.id, id));
  if (!before) throw new Error(`Personne #${id} introuvable`);
  const changes = diff(before, values);
  if (Object.keys(changes).length) {
    await db.update(persons).set(values).where(eq(persons.id, id));
    await recordEvent({ subjects: [{ type: "person", id }], kind: changes.status ? "status_changed" : "updated", text: ctx.note ?? null, data: { changes }, ...ctx });
  }
  return changes;
}

/** Lie une personne à une ferme, comme contact (agriculteur) ou comme conseiller en lien. */
export async function linkPersonToFarm(opts: { personId: number; farmId: number; as: "contact" | "advisor"; role?: string; note?: string }, ctx: Ctx) {
  if (opts.as === "contact") {
    await db.insert(farmContacts).values({ farmId: opts.farmId, personId: opts.personId, role: opts.role }).onDuplicateKeyUpdate({ set: { role: opts.role } });
  } else {
    await db.insert(advisorFarms).values({ advisorId: opts.personId, farmId: opts.farmId, note: opts.note }).onDuplicateKeyUpdate({ set: { note: opts.note } });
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
