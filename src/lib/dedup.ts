/**
 * Dédoublonnage des fermes : détection de paires candidates (téléphone, email, nom, point GPS),
 * refus de fusion mémorisé, et fusion (historique et liens fusionnés, champs choisis).
 */
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  advisorFarms,
  farmContacts,
  farmDuplicateDismissals,
  farmLinks,
  farms,
  farmStructures,
  farmTags,
  historySubjects,
  persons,
  projectFarms,
  type Farm,
} from "@/db/schema";
import { recordEvent } from "./history";
import { candidatePairs, type FarmFingerprint } from "./dedup-rules";

/** Empreintes (nom, GPS, téléphones et emails de la ferme et de ses contacts) de toutes les fermes actives */
export async function loadFarmFingerprints(): Promise<FarmFingerprint[]> {
  const rows = await db
    .select({
      id: farms.id,
      name: farms.name,
      lat: farms.lat,
      lng: farms.lng,
      farmPhone: farms.phone,
      farmEmail: farms.email,
      phone: persons.phone,
      email: persons.email,
    })
    .from(farms)
    .leftJoin(farmContacts, eq(farmContacts.farmId, farms.id))
    .leftJoin(persons, eq(persons.id, farmContacts.personId))
    .where(isNull(farms.mergedIntoId));
  const byId = new Map<number, FarmFingerprint>();
  const add = (list: string[], v: string | null) => v && !list.includes(v) && list.push(v);
  for (const r of rows) {
    const fp = byId.get(r.id) ?? { id: r.id, name: r.name, lat: r.lat, lng: r.lng, phones: [], emails: [] };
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

/** Mémorise que deux fermes sont distinctes : la paire ne sera plus proposée. */
export async function dismissDuplicate(idA: number, idB: number, userId: number | null) {
  const [a, b] = idA < idB ? [idA, idB] : [idB, idA];
  await db.insert(farmDuplicateDismissals).values({ farmIdA: a, farmIdB: b, decidedBy: userId }).onDuplicateKeyUpdate({ set: { decidedBy: userId } });
}

const MERGEABLE_FIELDS = ["name", "description", "address", "postalCode", "city", "department", "inseeCode", "lat", "lng", "sizeHa", "uth", "particularities", "email", "phone", "reviewNote", "sourcePersonId", "status", "statusReason"] as const satisfies readonly (keyof Farm)[];
export type MergeChoices = Partial<Record<(typeof MERGEABLE_FIELDS)[number], "keep" | "other">>;

/**
 * Fusionne `removeId` dans `keepId`. Pour chaque champ, `choices` indique la valeur gardée
 * (par défaut celle de la ferme conservée, ou celle de l'autre si la conservée est vide).
 * Les liens n-n et l'historique sont réunis ; la ferme absorbée est marquée `mergedIntoId`.
 */
export async function mergeFarms(keepId: number, removeId: number, choices: MergeChoices, userId: number | null) {
  if (keepId === removeId) throw new Error("Impossible de fusionner une ferme avec elle-même");
  await db.transaction(async (tx) => {
    const found = await tx.select().from(farms).where(inArray(farms.id, [keepId, removeId]));
    const keep = found.find((f) => f.id === keepId);
    const other = found.find((f) => f.id === removeId);
    if (!keep || !other) throw new Error("Ferme introuvable");

    const update: Partial<Farm> = {};
    for (const field of MERGEABLE_FIELDS) {
      const choice = choices[field] ?? (keep[field] == null || keep[field] === "" ? "other" : "keep");
      if (choice === "other") (update as Record<string, unknown>)[field] = other[field];
    }
    if (Object.keys(update).length) await tx.update(farms).set(update).where(eq(farms.id, keepId));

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
        authorId: userId,
      },
      tx,
    );
  });
}
