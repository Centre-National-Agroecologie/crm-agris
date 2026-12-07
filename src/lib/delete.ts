/**
 * Suppression définitive d'une ferme ou d'une personne (doublon créé par erreur, demande d'effacement…).
 * Pour une ferme qui n'existe plus ou une personne qui ne veut plus être sollicitée, préférer le statut
 * « ne plus solliciter » : la fiche et son historique sont alors conservés.
 *
 * La suppression efface la fiche, ses liens (contacts, tags, projets, structures, liens web) et les événements
 * d'historique qui ne concernaient qu'elle. Pour garder la mémoire des interactions, un événement « deleted »
 * est noté sur les fiches qui lui étaient liées (personnes, fermes, projets, structures).
 */
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { advisorFarms, farmContacts, farms, farmStructures, persons, personStructures, projectFarms, projectPersons } from "@/db/schema";
import { forgetSubjects, recordEvent, type Subject } from "./history";
import { syncPersonLocations } from "./person-location";

type Ctx = { authorId: number | null; origin?: string; note?: string };

const unique = (ids: number[]) => [...new Set(ids)];
const withNote = (text: string, note?: string) => (note?.trim() ? `${text} : ${note.trim()}` : text);

export async function deleteFarm(id: number, ctx: Ctx) {
  const contactIds = await db.transaction(async (tx) => {
    const [farm] = await tx.select({ id: farms.id, name: farms.name, city: farms.city, department: farms.department }).from(farms).where(eq(farms.id, id));
    if (!farm) throw new Error(`Ferme #${id} introuvable`);
    // Fiches fusionnées dans celle-ci : c'est la même ferme, elles disparaissent avec elle
    const ids = [id, ...(await tx.select({ id: farms.id }).from(farms).where(eq(farms.mergedIntoId, id))).map((r) => r.id)];
    const [contacts, advisors, projects, structures] = await Promise.all([
      tx.select({ id: farmContacts.personId }).from(farmContacts).where(inArray(farmContacts.farmId, ids)),
      tx.select({ id: advisorFarms.advisorId }).from(advisorFarms).where(inArray(advisorFarms.farmId, ids)),
      tx.select({ id: projectFarms.projectId }).from(projectFarms).where(inArray(projectFarms.farmId, ids)),
      tx.select({ id: farmStructures.structureId }).from(farmStructures).where(inArray(farmStructures.farmId, ids)),
    ]);
    await forgetSubjects("farm", ids, tx);
    await tx.delete(farms).where(inArray(farms.id, ids)); // liens supprimés en cascade
    const related: Subject[] = [
      ...unique([...contacts, ...advisors].map((r) => r.id)).map((id) => ({ type: "person" as const, id })),
      ...unique(projects.map((r) => r.id)).map((id) => ({ type: "project" as const, id })),
      ...unique(structures.map((r) => r.id)).map((id) => ({ type: "structure" as const, id })),
    ];
    if (related.length) {
      const place = [farm.city, farm.department && `(${farm.department})`].filter(Boolean).join(" ");
      await recordEvent(
        {
          subjects: related,
          kind: "deleted",
          text: withNote(`Ferme « ${farm.name} »${place ? ` ${place}` : ""} supprimée`, ctx.note),
          data: { farm },
          authorId: ctx.authorId,
          origin: ctx.origin ?? "web",
        },
        tx,
      );
    }
    return unique(contacts.map((r) => r.id));
  });
  // Contacts placés au point de cette ferme : point recalculé (hors transaction, appel au géocodeur possible)
  await syncPersonLocations(contactIds);
  return { deleted: true, id };
}

export async function deletePerson(id: number, ctx: Ctx) {
  await db.transaction(async (tx) => {
    const [person] = await tx.select({ id: persons.id, firstName: persons.firstName, lastName: persons.lastName }).from(persons).where(eq(persons.id, id));
    if (!person) throw new Error(`Personne #${id} introuvable`);
    const [asContact, asAdvisor, projects, structures] = await Promise.all([
      tx.select({ id: farmContacts.farmId }).from(farmContacts).where(eq(farmContacts.personId, id)),
      tx.select({ id: advisorFarms.farmId }).from(advisorFarms).where(eq(advisorFarms.advisorId, id)),
      tx.select({ id: projectPersons.projectId }).from(projectPersons).where(eq(projectPersons.personId, id)),
      tx.select({ id: personStructures.structureId }).from(personStructures).where(eq(personStructures.personId, id)),
    ]);
    await forgetSubjects("person", [id], tx);
    await tx.delete(persons).where(eq(persons.id, id)); // liens supprimés en cascade, source des fermes mise à null
    const related: Subject[] = [
      ...unique([...asContact, ...asAdvisor].map((r) => r.id)).map((id) => ({ type: "farm" as const, id })),
      ...unique(projects.map((r) => r.id)).map((id) => ({ type: "project" as const, id })),
      ...unique(structures.map((r) => r.id)).map((id) => ({ type: "structure" as const, id })),
    ];
    if (related.length) {
      const name = [person.firstName, person.lastName].filter(Boolean).join(" ");
      await recordEvent(
        { subjects: related, kind: "deleted", text: withNote(`Personne « ${name} » supprimée`, ctx.note), data: { person }, authorId: ctx.authorId, origin: ctx.origin ?? "web" },
        tx,
      );
    }
  });
  return { deleted: true, id };
}
