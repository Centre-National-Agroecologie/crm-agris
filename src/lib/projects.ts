/** Projets sur lesquels on a travaillé avec des fermes et des personnes, avec leurs liens (wiki, Google Drive…). */
import { and, asc, desc, eq, inArray, like, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, type Executor } from "@/db";
import { projectFarms, projectLinks, projectPersons, projects } from "@/db/schema";
import { diff, listEvents, recordEvent, type Subject } from "./history";
import { emptyToNull } from "./normalize";
import { recordLinkPublications, refreshMissingPreviews, withoutRedundantVideos, withPreviews } from "./link-preview";

type Ctx = { authorId: number | null; origin?: string; note?: string };

/** Renvoie l'id d'un projet existant (id ou nom exact, casse ignorée par MySQL) ou le crée. */
export async function findOrCreateProject(p: number | string, q: Executor = db): Promise<number> {
  if (typeof p === "number") return p;
  const [existing] = await q.select({ id: projects.id }).from(projects).where(eq(projects.name, p));
  if (existing) return existing.id;
  const [res] = await q.insert(projects).values({ name: p });
  await recordEvent({ subjects: [{ type: "project", id: res.insertId }], kind: "created", text: null }, q);
  return res.insertId;
}

// Sous-requêtes corrélées : la table externe est nommée explicitement (`${projects.id}` serait rendu `id` sans
// préfixe, et MySQL le rattacherait à la table de la sous-requête : compteurs toujours à 0)
const farmCount = sql<number>`(select count(*) from project_farms pf join farms f on f.id = pf.farm_id where pf.project_id = projects.id and f.merged_into_id is null)`;
const personCount = sql<number>`(select count(*) from project_persons pp where pp.project_id = projects.id)`;

/** Projets (les plus récents d'abord), avec le nombre de fermes et de personnes */
export async function searchProjects(q = "", limit = 50) {
  const rows = await db
    .select({ id: projects.id, name: projects.name, description: projects.description, startDate: projects.startDate, endDate: projects.endDate, farmCount, personCount })
    .from(projects)
    .where(q ? or(like(projects.name, `%${q}%`), like(projects.description, `%${q}%`)) : undefined)
    .orderBy(desc(projects.startDate), asc(projects.name))
    .limit(limit);
  return rows.map((r) => ({ ...r, farmCount: Number(r.farmCount), personCount: Number(r.personCount) }));
}

export async function getProject(id: number) {
  const project = await db.query.projects.findFirst({
    where: eq(projects.id, id),
    with: { farms: { with: { farm: true } }, persons: { with: { person: true } }, links: { orderBy: asc(projectLinks.id) } },
  });
  if (!project) return null;
  // Aperçus des liens : calculés une fois puis gardés en base ; on complète ceux qui manquent
  const refreshed = await refreshMissingPreviews(project.links, "project");
  const links = refreshed.length ? await db.select().from(projectLinks).where(eq(projectLinks.projectId, id)).orderBy(asc(projectLinks.id)) : project.links;
  return { ...project, links, farms: project.farms.filter((f) => !f.farm.mergedIntoId), history: await listEvents({ type: "project", id }) };
}

const isoDay = z.union([z.literal(""), z.iso.date()]);

export const projectCreateSchema = z.object({
  name: z.string().trim().min(1, "Le nom est obligatoire"),
  description: z.string().optional(),
  /** Dates AAAA-MM-JJ ; chaîne vide pour effacer */
  startDate: isoDay.optional(),
  endDate: isoDay.optional(),
});

const toDates = (d: { startDate?: string; endDate?: string }) => ({
  ...(d.startDate !== undefined ? { startDate: d.startDate ? new Date(d.startDate) : null } : {}),
  ...(d.endDate !== undefined ? { endDate: d.endDate ? new Date(d.endDate) : null } : {}),
});

export async function createProject(input: z.input<typeof projectCreateSchema>, ctx: Ctx) {
  const data = projectCreateSchema.parse(input);
  const [existing] = await db.select({ id: projects.id }).from(projects).where(eq(projects.name, data.name));
  if (existing) return { id: existing.id, existing: true };
  const [res] = await db.insert(projects).values({ ...emptyToNull({ name: data.name, description: data.description }), ...toDates(data) } as typeof projects.$inferInsert);
  await recordEvent({ subjects: [{ type: "project", id: res.insertId }], kind: "created", text: ctx.note ?? null, authorId: ctx.authorId, origin: ctx.origin });
  return { id: res.insertId, existing: false };
}

export const projectUpdateSchema = projectCreateSchema.partial().extend({
  addFarmIds: z.array(z.number().int()).optional(),
  removeFarmIds: z.array(z.number().int()).optional(),
  addPersonIds: z.array(z.number().int()).optional(),
  removePersonIds: z.array(z.number().int()).optional(),
  /** Liens : l'URL suffit (titre et illustration lus sur la page) ; label conseillé pour un lien Google Drive (page privée) */
  addLinks: z.array(z.object({ url: z.url(), label: z.string().optional() })).optional(),
  removeLinkIds: z.array(z.number().int()).optional(),
});

/** Modifie un projet et ses participants ; l'événement apparaît aussi dans l'historique des fiches ajoutées/retirées */
export async function updateProject(id: number, input: z.input<typeof projectUpdateSchema>, ctx: Ctx) {
  const { addFarmIds = [], removeFarmIds = [], addPersonIds = [], removePersonIds = [], addLinks = [], removeLinkIds = [], startDate, endDate, ...fields } = projectUpdateSchema.parse(input);
  // Aperçu des nouveaux liens (hors transaction : lecture des pages)
  // Vidéo déjà présentée par une page Triple Performance du projet : seule la page est gardée
  const { links: newLinks, skipped: skippedLinks, removeIds: redundantVideoIds } = await withoutRedundantVideos("project", id, await withPreviews(addLinks));
  const linkIdsToRemove = [...removeLinkIds, ...redundantVideoIds];
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(projects).where(eq(projects.id, id));
    if (!before) throw new Error(`Projet #${id} introuvable`);
    const values = { ...emptyToNull(fields), ...toDates({ startDate, endDate }) };
    const changes = diff(before, values);
    if (Object.keys(changes).length) await tx.update(projects).set(values).where(eq(projects.id, id));
    for (const farmId of addFarmIds) await tx.insert(projectFarms).values({ projectId: id, farmId }).onDuplicateKeyUpdate({ set: { farmId } });
    if (removeFarmIds.length) await tx.delete(projectFarms).where(and(eq(projectFarms.projectId, id), inArray(projectFarms.farmId, removeFarmIds)));
    for (const personId of addPersonIds) await tx.insert(projectPersons).values({ projectId: id, personId }).onDuplicateKeyUpdate({ set: { personId } });
    if (removePersonIds.length) await tx.delete(projectPersons).where(and(eq(projectPersons.projectId, id), inArray(projectPersons.personId, removePersonIds)));
    if (newLinks.length) await tx.insert(projectLinks).values(newLinks.map((l) => ({ ...l, projectId: id })));
    await recordLinkPublications({ type: "project", id }, newLinks, ctx, tx);
    // Liens supprimés : on garde leur URL dans l'historique
    const removedLinks = linkIdsToRemove.length
      ? await tx.select({ url: projectLinks.url, title: projectLinks.title }).from(projectLinks).where(and(eq(projectLinks.projectId, id), inArray(projectLinks.id, linkIdsToRemove)))
      : [];
    if (removedLinks.length) await tx.delete(projectLinks).where(and(eq(projectLinks.projectId, id), inArray(projectLinks.id, linkIdsToRemove)));

    const linked: Subject[] = [
      ...[...addFarmIds, ...removeFarmIds].map((fid) => ({ type: "farm" as const, id: fid })),
      ...[...addPersonIds, ...removePersonIds].map((pid) => ({ type: "person" as const, id: pid })),
    ];
    if (Object.keys(changes).length || linked.length || newLinks.length || skippedLinks.length || removedLinks.length) {
      await recordEvent(
        {
          subjects: [{ type: "project", id }, ...linked],
          kind: "updated",
          text: ctx.note ?? null,
          data: { changes, addedFarmIds: addFarmIds, removedFarmIds: removeFarmIds, addedPersonIds: addPersonIds, removedPersonIds: removePersonIds, addedLinks: newLinks.map(({ url, title }) => ({ url, title })), removedLinks, ...(skippedLinks.length ? { skippedLinks: skippedLinks.map(({ url, title }) => ({ url, title })) } : {}) },
          authorId: ctx.authorId,
          origin: ctx.origin,
        },
        tx,
      );
    }
    return { changes, addedFarmIds: addFarmIds, removedFarmIds: removeFarmIds, addedPersonIds: addPersonIds, removedPersonIds: removePersonIds };
  });
}

