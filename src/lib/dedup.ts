/**
 * Dédoublonnage des fermes : détection de paires candidates (téléphone, email, nom, point GPS),
 * refus de fusion mémorisé, et fusion (historique et liens fusionnés, champs choisis).
 */
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, type Executor } from "@/db";
import {
  advisorFarms,
  farmContacts,
  farmDuplicateDismissals,
  farmLinks,
  farms,
  farmStructures,
  farmTags,
  historySubjects,
  personLinks,
  persons,
  personStructures,
  personTags,
  projectFarms,
  projectPersons,
  tags,
  type Farm,
} from "@/db/schema";
import { syncPersonLocations } from "./person-location";
import { recordEvent } from "./history";
import { candidatePairs, isApproxPrecision, type FarmFingerprint } from "./dedup-rules";
import { duplicateContactPairs, mergedPersonValues } from "./person-rules";

/** Empreintes (nom, GPS, téléphones et emails de la ferme et de ses contacts) de toutes les fermes actives */
export async function loadFarmFingerprints(): Promise<FarmFingerprint[]> {
  const rows = await db
    .select({
      id: farms.id,
      name: farms.name,
      lat: farms.lat,
      lng: farms.lng,
      department: farms.department,
      country: farms.country,
      geoPrecision: farms.geoPrecision,
      farmPhone: farms.phone,
      farmEmail: farms.email,
      phone: persons.phone,
      email: persons.email,
      firstName: persons.firstName,
      lastName: persons.lastName,
    })
    .from(farms)
    .leftJoin(farmContacts, eq(farmContacts.farmId, farms.id))
    .leftJoin(persons, eq(persons.id, farmContacts.personId))
    .where(isNull(farms.mergedIntoId));
  const byId = new Map<number, FarmFingerprint>();
  const add = (list: string[], v: string | null) => v && !list.includes(v) && list.push(v);
  for (const r of rows) {
    const fp: FarmFingerprint = byId.get(r.id) ?? {
      id: r.id,
      name: r.name,
      lat: r.lat,
      lng: r.lng,
      department: r.department,
      country: r.country,
      approxPoint: isApproxPrecision(r.geoPrecision),
      phones: [],
      emails: [],
      contacts: [],
    };
    if (r.lastName) fp.contacts!.push({ firstName: r.firstName, lastName: r.lastName });
    add(fp.phones, r.farmPhone);
    add(fp.phones, r.phone);
    add(fp.emails, r.farmEmail);
    add(fp.emails, r.email);
    byId.set(r.id, fp);
  }
  return [...byId.values()];
}

export async function findDuplicateFarms() {
  const dismissed = new Set((await db.select().from(farmDuplicateDismissals)).map((d) => `${d.farmIdA}-${d.farmIdB}`));
  return candidatePairs(await loadFarmFingerprints()).filter((p) => !dismissed.has(`${p.a.id}-${p.b.id}`));
}

type Ctx = { authorId: number | null; origin?: string };

/**
 * Paires candidates enrichies pour l'écran de dédoublonnage : tous les champs fusionnables des deux fermes,
 * leurs contacts, tags et nombre d'événements d'historique.
 */
export async function listDuplicateCandidates(limit = 20) {
  const all = await findDuplicateFarms();
  const pairs = all.slice(0, limit);
  const ids = [...new Set(pairs.flatMap((p) => [p.a.id, p.b.id]))];
  if (!ids.length) return { total: 0, pairs: [] };
  const [rows, contacts, tagRows, eventCounts] = await Promise.all([
    db.select().from(farms).where(inArray(farms.id, ids)),
    db
      .select({ farmId: farmContacts.farmId, firstName: persons.firstName, lastName: persons.lastName, phone: persons.phone, email: persons.email })
      .from(farmContacts)
      .innerJoin(persons, eq(persons.id, farmContacts.personId))
      .where(inArray(farmContacts.farmId, ids)),
    db
      .select({ farmId: farmTags.farmId, name: tags.name })
      .from(farmTags)
      .innerJoin(tags, eq(tags.id, farmTags.tagId))
      .where(inArray(farmTags.farmId, ids)),
    db
      .select({ farmId: historySubjects.subjectId, count: sql<number>`count(*)` })
      .from(historySubjects)
      .where(and(eq(historySubjects.subjectType, "farm"), inArray(historySubjects.subjectId, ids)))
      .groupBy(historySubjects.subjectId),
  ]);
  const detail = (id: number) => {
    const farm = rows.find((r) => r.id === id)!;
    return {
      ...farm,
      contacts: contacts.filter((c) => c.farmId === id).map(({ farmId: _, ...c }) => c),
      tags: tagRows.filter((t) => t.farmId === id).map((t) => t.name),
      eventCount: Number(eventCounts.find((e) => e.farmId === id)?.count ?? 0),
    };
  };
  return { total: all.length, pairs: pairs.map((p) => ({ a: detail(p.a.id), b: detail(p.b.id), reasons: p.reasons })) };
}

/** Mémorise que deux fermes sont distinctes : la paire ne sera plus proposée. */
export async function dismissDuplicate(idA: number, idB: number, ctx: Ctx) {
  const [a, b] = idA < idB ? [idA, idB] : [idB, idA];
  await db.transaction(async (tx) => {
    await tx.insert(farmDuplicateDismissals).values({ farmIdA: a, farmIdB: b, decidedBy: ctx.authorId }).onDuplicateKeyUpdate({ set: { decidedBy: ctx.authorId } });
    const names = await tx.select({ id: farms.id, name: farms.name }).from(farms).where(inArray(farms.id, [a, b]));
    const name = (id: number) => names.find((n) => n.id === id)?.name ?? `#${id}`;
    await recordEvent(
      {
        subjects: [{ type: "farm", id: a }, { type: "farm", id: b }],
        // Décision sur les fiches : historique de modification, pas une interaction
        kind: "updated",
        text: `« ${name(a)} » et « ${name(b)} » sont deux fermes distinctes (pas de fusion)`,
        authorId: ctx.authorId,
        origin: ctx.origin,
      },
      tx,
    );
  });
}

export const MERGEABLE_FIELDS = ["name", "description", "address", "postalCode", "city", "department", "country", "region", "inseeCode", "lat", "lng", "sizeHa", "uth", "particularities", "equipment", "email", "phone", "reviewNote", "sourcePersonId", "status", "statusReason", "contactProcedure"] as const satisfies readonly (keyof Farm)[];
export type MergeChoices = Partial<Record<(typeof MERGEABLE_FIELDS)[number], "keep" | "other">>;

/**
 * Fusionne `removeId` dans `keepId`. Pour chaque champ, `choices` indique la valeur gardée
 * (par défaut celle de la ferme conservée, ou celle de l'autre si la conservée est vide).
 * Les liens n-n et l'historique sont réunis ; la ferme absorbée est marquée `mergedIntoId`.
 */
export async function mergeFarms(keepId: number, removeId: number, choices: MergeChoices, ctx: Ctx) {
  if (keepId === removeId) throw new Error("Impossible de fusionner une ferme avec elle-même");
  await db.transaction(async (tx) => {
    const found = await tx.select().from(farms).where(inArray(farms.id, [keepId, removeId]));
    const keep = found.find((f) => f.id === keepId);
    const other = found.find((f) => f.id === removeId);
    if (!keep || !other) throw new Error("Ferme introuvable");
    if (keep.mergedIntoId || other.mergedIntoId) throw new Error("L'une des deux fermes a déjà été fusionnée");

    const update: Partial<Farm> = {};
    for (const field of MERGEABLE_FIELDS) {
      const choice = choices[field] ?? (keep[field] == null || keep[field] === "" ? "other" : "keep");
      if (choice === "other") (update as Record<string, unknown>)[field] = other[field];
    }
    if (Object.keys(update).length) await tx.update(farms).set(update).where(eq(farms.id, keepId));

    // Contacts des deux fermes : leur point par défaut (celui de leur ferme) est recalculé après la fusion
    const contactIds = (await tx.select({ id: farmContacts.personId }).from(farmContacts).where(inArray(farmContacts.farmId, [keepId, removeId]))).map((r) => r.id);

    // Tables de liaison : on réaffecte en ignorant les doublons de clé primaire
    for (const table of [farmContacts, farmTags, farmStructures, projectFarms, advisorFarms]) {
      await tx.execute(sql`update ignore ${table} set farm_id = ${keepId} where farm_id = ${removeId}`);
      await tx.delete(table).where(eq(table.farmId, removeId));
    }
    await tx.update(farmLinks).set({ farmId: keepId }).where(eq(farmLinks.farmId, removeId));
    await tx.execute(
      sql`update ignore ${historySubjects} set subject_id = ${keepId} where subject_type = 'farm' and subject_id = ${removeId}`,
    );
    await tx.delete(historySubjects).where(and(eq(historySubjects.subjectType, "farm"), eq(historySubjects.subjectId, removeId)));

    await tx.update(farms).set({ mergedIntoId: keepId, status: "do_not_contact", statusReason: `Fusionnée dans #${keepId}` }).where(eq(farms.id, removeId));
    await recordEvent(
      {
        subjects: [{ type: "farm", id: keepId }, { type: "farm", id: removeId }],
        kind: "merged",
        text: `Fusion de « ${other.name} » (#${removeId}) dans cette fiche`,
        data: { removedFarm: other, choices },
        authorId: ctx.authorId,
        origin: ctx.origin,
      },
      tx,
    );
    // Le même agriculteur avait une fiche par ferme : ses fiches sont réunies
    const contacts = await tx
      .select({ id: persons.id, firstName: persons.firstName, lastName: persons.lastName, email: persons.email, phone: persons.phone })
      .from(farmContacts)
      .innerJoin(persons, eq(persons.id, farmContacts.personId))
      .where(eq(farmContacts.farmId, keepId));
    const pairs = duplicateContactPairs(contacts);
    for (const [keepPerson, removePerson] of pairs) await mergePersons(keepPerson, removePerson, ctx, tx);
    const removed = new Set(pairs.map(([, r]) => r));
    await syncPersonLocations(contactIds.filter((id) => !removed.has(id)), tx);
  });
}

/**
 * Fusion de deux fiches d'une même personne : la fiche `removeId` est réunie dans `keepId` (fermes, conseils,
 * structures, tags, projets, liens web, historique), ses informations complètent la fiche gardée, puis elle est
 * supprimée. Un événement « merged » garde trace de la fiche fusionnée. Dans une transaction (`q`), l'appelant
 * recalcule ensuite la localisation (`syncPersonLocations`).
 */
export async function mergePersons(keepId: number, removeId: number, ctx: Ctx, q?: Executor): Promise<void> {
  if (keepId === removeId) throw new Error("Impossible de fusionner une personne avec elle-même");
  if (!q) {
    await db.transaction((tx) => mergePersons(keepId, removeId, ctx, tx));
    return syncPersonLocations([keepId]);
  }
  const found = await q.select().from(persons).where(inArray(persons.id, [keepId, removeId]));
  const keep = found.find((p) => p.id === keepId);
  const other = found.find((p) => p.id === removeId);
  if (!keep || !other) throw new Error("Personne introuvable");

  const values = mergedPersonValues(keep, other);
  if (Object.keys(values).length) await q.update(persons).set(values).where(eq(persons.id, keepId));

  // Rôle et contact principal sur une ferme commune : on garde l'information de l'autre fiche si elle manque
  const otherFarms = await q.select().from(farmContacts).where(eq(farmContacts.personId, removeId));
  for (const fc of otherFarms) {
    const onFarm = and(eq(farmContacts.farmId, fc.farmId), eq(farmContacts.personId, keepId));
    if (fc.isPrimary) await q.update(farmContacts).set({ isPrimary: true }).where(onFarm);
    if (fc.role) await q.update(farmContacts).set({ role: fc.role }).where(and(onFarm, isNull(farmContacts.role)));
  }
  for (const table of [farmContacts, personStructures, personTags, projectPersons]) {
    await q.execute(sql`update ignore ${table} set person_id = ${keepId} where person_id = ${removeId}`);
  }
  await q.execute(sql`update ignore ${advisorFarms} set advisor_id = ${keepId} where advisor_id = ${removeId}`);
  await q.update(personLinks).set({ personId: keepId }).where(eq(personLinks.personId, removeId));
  await q.update(farms).set({ sourcePersonId: keepId }).where(eq(farms.sourcePersonId, removeId));
  await q.execute(
    sql`update ignore ${historySubjects} set subject_id = ${keepId} where subject_type = 'person' and subject_id = ${removeId}`,
  );
  await q.delete(historySubjects).where(and(eq(historySubjects.subjectType, "person"), eq(historySubjects.subjectId, removeId)));
  await q.delete(persons).where(eq(persons.id, removeId)); // liens restés en double supprimés en cascade

  const name = [other.firstName, other.lastName].filter(Boolean).join(" ");
  await recordEvent(
    {
      subjects: [{ type: "person", id: keepId }],
      kind: "merged",
      text: `Fusion de la fiche en double « ${name} » (#${removeId}) dans cette fiche`,
      data: { removedPerson: other },
      authorId: ctx.authorId,
      origin: ctx.origin,
    },
    q,
  );
}
