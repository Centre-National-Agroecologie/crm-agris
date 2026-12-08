/**
 * Service "personnes" : agriculteurs et conseillers (même table, un conseiller peut être agriculteur).
 */
import { and, asc, eq, inArray, like, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { advisorFarms, farmContacts, farms, personLinks, persons, personStructures, personTags, projectPersons, tags } from "@/db/schema";
import { countryField, departmentFor, farmCreateSchema, findSamePerson, isoDate, locationValues, personInput, upsertPerson, upsertTag } from "./farms";
import { DEFAULT_COUNTRY, isFrance } from "./countries";
import { completeLocation } from "./geocode";
import { syncPersonLocations } from "./person-location";
import { recordLinkPublications, refreshMissingPreviews, withoutRedundantVideos, withPreviews } from "./link-preview";
import { diff, listEvents, recordEvent } from "./history";
import { emptyToNull, normalizePhone, strictEmail, strictPhone } from "./normalize";
import { findOrCreateProject } from "./projects";
import { historyMatch, matchExcerpts, type SearchMatch } from "./text-search";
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
        like(persons.jobTitle, term),
        like(persons.description, term),
        like(persons.notes, term),
        phone ? eq(persons.phone, phone) : undefined,
        inArray(persons.id, historyMatch("person", term)),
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
  const excerpts = opts.q
    ? await matchExcerpts("person", rows, opts.q, {
        visible: (r) => [r.firstName, r.lastName, `${r.firstName ?? ""} ${r.lastName}`, r.email],
        hidden: [
          { label: "Fonction", get: (r) => r.jobTitle },
          { label: "Présentation", get: (r) => r.description },
          { label: "Notes", get: (r) => r.notes },
        ],
      })
    : new Map<number, SearchMatch>();
  return rows.map((r) => ({
    ...r,
    /** Pourquoi la personne correspond, quand ce n'est pas dans son nom ou son email (extrait) */
    match: excerpts.get(r.id) ?? null,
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
      links: { orderBy: asc(personLinks.id) },
    },
  });
  if (!person) return null;
  // Aperçus des liens : calculés une fois puis gardés en base ; on complète ceux qui manquent
  const refreshed = await refreshMissingPreviews(person.links, "person");
  const links = refreshed.length ? await db.select().from(personLinks).where(eq(personLinks.personId, id)).orderBy(asc(personLinks.id)) : person.links;
  return {
    ...person,
    links,
    // Les fermes fusionnées ne sont plus affichées (leurs liens ont été reportés sur la ferme cible)
    farms: person.farms.filter((f) => !f.farm.mergedIntoId),
    advisedFarms: person.advisedFarms.filter((f) => !f.farm.mergedIntoId),
    history: await listEvents({ type: "person", id }),
  };
}

export const personCreateSchema = personInput.omit({ id: true }).extend({
  isAdvisor: z.boolean().default(false),
  isFarmer: z.boolean().default(false),
  jobTitle: z.string().optional(),
  /** Présentation de la personne (parcours, pratiques, rôle) */
  description: z.string().optional(),
  notes: z.string().optional(),
  /** Localisation (adresse, ville, code postal, département) ; sans point GPS, il est calculé (même approximatif) */
  address: z.string().optional(),
  city: z.string().optional(),
  postalCode: z.string().optional(),
  department: farmCreateSchema.shape.department,
  country: countryField.optional(),
  region: z.string().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  geoPrecision: farmCreateSchema.shape.geoPrecision,
  reviewNote: z.string().optional(),
  /** Thématiques : tags existants (ids) ou nouveaux (catégorie + nom), même vocabulaire que les fermes */
  tags: farmCreateSchema.shape.tags,
  /** Structures existantes (ids) ou à créer (nom + type) */
  structures: z.array(structureRef).default([]),
  projects: z.array(z.union([z.number().int(), z.string().trim().min(1)])).default([]),
  /** Liens (page Triple Performance « Utilisateur: », profil, vidéo…) : titre et illustration lus automatiquement */
  links: farmCreateSchema.shape.links,
  sourceNote: z.string().optional(),
  occurredAt: isoDate.optional(),
});


/** Crée une personne, ou complète celle qui existe déjà (même email/téléphone et même nom). */
export async function createPerson(input: z.input<typeof personCreateSchema>, ctx: Ctx) {
  const data = personCreateSchema.parse(input);
  const country = data.country ?? DEFAULT_COUNTRY;
  const existing = await findSamePerson(data, db, country);
  const id = existing ?? (await upsertPerson(db, data, ctx.authorId, country));
  // Complète la fiche (sans écraser l'existant par du vide)
  const department = departmentFor(country, data.postalCode, data.department);
  const location = {
    ...(data.country ? { country } : {}),
    ...(department ? { department } : {}),
    ...(!isFrance(country) && data.region ? { region: data.region } : {}),
  };
  const extra = Object.fromEntries(
    Object.entries({
      isAdvisor: data.isAdvisor || undefined,
      isFarmer: data.isFarmer || undefined,
      jobTitle: data.jobTitle,
      description: data.description,
      notes: data.notes,
      address: data.address,
      city: data.city,
      postalCode: data.postalCode,
      lat: data.lat,
      lng: data.lng,
      geoPrecision: data.lat != null ? (data.geoPrecision ?? null) : undefined,
      reviewNote: data.reviewNote,
      ...location,
    }).filter(([, v]) => v !== undefined && v !== ""),
  );
  // Point calculé à partir de la localisation (fiche existante complétée ou nouvelle)
  const [current] = await db.select().from(persons).where(eq(persons.id, id));
  if (current) Object.assign(extra, await completeLocation(current, extra));
  if (Object.keys(extra).length) await db.update(persons).set(extra).where(eq(persons.id, id));
  // Sans localisation propre : point de sa ferme
  await syncPersonLocations([id]);
  for (const t of data.tags) {
    await db.insert(personTags).values({ personId: id, tagId: await upsertTag(t) }).onDuplicateKeyUpdate({ set: { personId: id } });
  }
  for (const s of data.structures) {
    await db.insert(personStructures).values({ personId: id, structureId: await findOrCreateStructure(s) }).onDuplicateKeyUpdate({ set: { personId: id } });
  }
  for (const p of data.projects) {
    await db.insert(projectPersons).values({ personId: id, projectId: await findOrCreateProject(p) }).onDuplicateKeyUpdate({ set: { personId: id } });
  }
  // Liens : ceux déjà présents sur la fiche ne sont pas dupliqués
  const known = new Set((await db.select({ url: personLinks.url }).from(personLinks).where(eq(personLinks.personId, id))).map((l) => l.url));
  // Vidéo déjà présentée par une page Triple Performance de la fiche : seule la page est gardée
  const { links: newLinks, removeIds: redundantVideoIds } = await withoutRedundantVideos("person", id, await withPreviews(data.links.filter((l) => !known.has(l.url))));
  const removedLinks = redundantVideoIds.length ? await db.select({ url: personLinks.url, title: personLinks.title }).from(personLinks).where(inArray(personLinks.id, redundantVideoIds)) : [];
  if (removedLinks.length) await db.delete(personLinks).where(and(eq(personLinks.personId, id), inArray(personLinks.id, redundantVideoIds)));
  if (newLinks.length) await db.insert(personLinks).values(newLinks.map((l) => ({ ...l, personId: id })));
  await recordLinkPublications({ type: "person", id }, newLinks, ctx);
  if (existing && (newLinks.length || removedLinks.length)) {
    await recordEvent({ subjects: [{ type: "person", id }], kind: "updated", text: data.sourceNote || null, data: { addedLinks: newLinks.map((l) => ({ url: l.url })), removedLinks }, ...ctx });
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
  description: z.string().optional(),
  notes: z.string().optional(),
  isAdvisor: z.boolean().optional(),
  isFarmer: z.boolean().optional(),
  status: z.enum(["active", "do_not_contact"]).optional(),
  statusReason: z.string().optional(),
  /** Procédure de contact (texte libre) ; chaîne vide pour l'effacer */
  contactProcedure: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  postalCode: z.string().optional(),
  department: farmCreateSchema.shape.department,
  country: countryField.optional(),
  region: z.string().optional(),
  // null efface la valeur
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
  geoPrecision: farmCreateSchema.shape.geoPrecision.unwrap().nullable().optional(),
  /** Motif de vérification ; chaîne vide pour indiquer que la fiche est vérifiée */
  reviewNote: z.string().optional(),
  addTags: farmCreateSchema.shape.tags.optional(),
  removeTagIds: z.array(z.number().int()).optional(),
  /** Structures existantes (ids) ou à créer (nom + type) */
  addStructures: z.array(structureRef).optional(),
  removeStructureIds: z.array(z.number().int()).optional(),
  addProjects: z.array(z.union([z.number().int(), z.string().trim().min(1)])).optional(),
  removeProjectIds: z.array(z.number().int()).optional(),
  addLinks: farmCreateSchema.shape.links.optional(),
  removeLinkIds: z.array(z.number().int()).optional(),
});

export async function updatePerson(id: number, input: z.input<typeof personUpdateSchema>, ctx: Ctx & { note?: string }) {
  const { addTags, removeTagIds, addStructures, removeStructureIds, addProjects, removeProjectIds, addLinks, removeLinkIds, ...data } = personUpdateSchema.parse(input);
  const [current] = await db.select().from(persons).where(eq(persons.id, id));
  const country = data.country ?? current?.country ?? DEFAULT_COUNTRY;
  const values = {
    ...emptyToNull(data),
    ...locationValues(country, data),
    ...(data.reviewNote !== undefined ? { reviewNote: data.reviewNote || null } : {}),
    ...(data.phone !== undefined ? { phone: strictPhone(data.phone, country) } : {}),
    ...(data.email !== undefined ? { email: strictEmail(data.email) } : {}),
  };
  // Point recalculé si absent ou si la localisation change (hors transaction : appel réseau au géocodeur)
  if (current) Object.assign(values, await completeLocation(current, values));
  // Aperçu des nouveaux liens (hors transaction : lecture des pages)
  // Vidéo déjà présentée par une page Triple Performance de la fiche : seule la page est gardée
  const { links: newLinks, skipped: skippedLinks, removeIds: redundantVideoIds } = await withoutRedundantVideos("person", id, await withPreviews(addLinks ?? []));
  const linkIdsToRemove = [...(removeLinkIds ?? []), ...redundantVideoIds];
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

    if (newLinks.length) await tx.insert(personLinks).values(newLinks.map((l) => ({ ...l, personId: id })));
    await recordLinkPublications({ type: "person", id }, newLinks, ctx, tx);
    // Liens supprimés : on garde leur URL dans l'historique
    const removedLinks = linkIdsToRemove.length
      ? await tx.select({ url: personLinks.url, title: personLinks.title }).from(personLinks).where(and(eq(personLinks.personId, id), inArray(personLinks.id, linkIdsToRemove)))
      : [];
    if (removedLinks.length) await tx.delete(personLinks).where(and(eq(personLinks.personId, id), inArray(personLinks.id, linkIdsToRemove)));

    const relationsChanged = [addedTagIds, removeTagIds, addedStructureIds, removeStructureIds, addedProjectIds, removeProjectIds, newLinks, skippedLinks, removedLinks].some((l) => l?.length);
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
            addedLinks: newLinks.map(({ url, title }) => ({ url, title })),
            removedLinks,
            ...(skippedLinks.length ? { skippedLinks: skippedLinks.map(({ url, title }) => ({ url, title })) } : {}),
          },
          ...ctx,
        },
        tx,
      );
    }
    // Localisation effacée ou réduite au département : retour au point de sa ferme
    if (changes.lat || changes.lng || changes.geoPrecision) await syncPersonLocations([id], tx);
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
    await syncPersonLocations([opts.personId]);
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
    await syncPersonLocations([opts.personId]);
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
