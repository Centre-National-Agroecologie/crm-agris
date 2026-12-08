/**
 * Triple Performance : réalignement des projets des fermes ayant des liens vers le wiki sur l'attribut
 * « A été créé dans le cadre du projet » (Semantic MediaWiki). Voir tripleperformance-rules.ts pour les règles.
 */
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { farmLinks, farms, projectFarms, projects } from "@/db/schema";
import { updateFarm } from "./farms";
import { createProject } from "./projects";
import { normalizePageTitle, planRealignment } from "./tripleperformance-rules";

const WIKI = "https://wiki.tripleperformance.fr";
export const PROJECT_ATTRIBUTE = "A été créé dans le cadre du projet";
const PAGE_SIZE = 500;

/** Pages du wiki ayant l'attribut, avec ses valeurs brutes (titre normalisé → valeurs) */
export async function fetchProjectAttribute(): Promise<Map<string, string[]>> {
  const pages = new Map<string, string[]>();
  for (let offset = 0; offset < 20_000; ) {
    const query = `[[${PROJECT_ATTRIBUTE}::+]]|?${PROJECT_ATTRIBUTE}|limit=${PAGE_SIZE}|offset=${offset}`;
    const res = await fetch(`${WIKI}/api.php?action=ask&format=json&query=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`Triple Performance : réponse ${res.status}`);
    const data = (await res.json()) as {
      query?: { results?: Record<string, { printouts: Record<string, ({ fulltext?: string } | string)[]> }> };
      "query-continue-offset"?: number;
    };
    for (const [title, r] of Object.entries(data.query?.results ?? {})) {
      const values = (r.printouts[PROJECT_ATTRIBUTE] ?? []).map((v) => (typeof v === "string" ? v : (v.fulltext ?? ""))).filter(Boolean);
      pages.set(normalizePageTitle(title), values);
    }
    const next = data["query-continue-offset"];
    if (!next || next <= offset) break;
    offset = next;
  }
  return pages;
}

/** Plan de réalignement à partir de la base et du wiki (rien n'est écrit) */
export async function planTripleperformanceProjects() {
  const attribute = await fetchProjectAttribute();
  const crmProjects = await db.select({ id: projects.id, name: projects.name }).from(projects).orderBy(asc(projects.name));
  const linkRows = await db
    .select({ farmId: farms.id, name: farms.name, url: farmLinks.url })
    .from(farmLinks)
    .innerJoin(farms, eq(farms.id, farmLinks.farmId))
    .where(and(eq(farmLinks.kind, "triple_performance"), isNull(farms.mergedIntoId)))
    .orderBy(asc(farms.name));
  const farmIds = [...new Set(linkRows.map((r) => r.farmId))];
  const projectRows = farmIds.length
    ? await db
        .select({ farmId: projectFarms.farmId, id: projects.id, name: projects.name })
        .from(projectFarms)
        .innerJoin(projects, eq(projects.id, projectFarms.projectId))
        .where(inArray(projectFarms.farmId, farmIds))
    : [];
  const farmList = farmIds.map((id) => ({
    id,
    name: linkRows.find((r) => r.farmId === id)!.name,
    urls: linkRows.filter((r) => r.farmId === id).map((r) => r.url),
    projects: projectRows.filter((p) => p.farmId === id).map(({ id, name }) => ({ id, name })),
  }));
  return { attributePages: attribute.size, farmsWithLinks: farmList.length, ...planRealignment(farmList, attribute, crmProjects) };
}

export type TripleperformancePlan = Awaited<ReturnType<typeof planTripleperformanceProjects>>;

/** Applique le plan : projets manquants créés, puis chaque ferme mise à jour (tracé dans son historique de modification) */
export async function applyTripleperformancePlan(plan: TripleperformancePlan, ctx: { authorId: number | null; origin: string; note: string }) {
  const created = new Map<string, number>();
  for (const name of plan.createProjects) {
    const { id } = await createProject(
      { name, description: `Projet du wiki Triple Performance : ${WIKI}/wiki/${encodeURIComponent(name.replace(/ /g, "_"))}` },
      ctx,
    );
    created.set(name, id);
  }
  for (const f of plan.farms) {
    await updateFarm(
      f.farmId,
      { removeProjectIds: f.remove.map((p) => p.id), addProjects: f.add.map((p) => ("id" in p ? p.id : created.get(p.name)!)) },
      ctx,
    );
  }
  return { createdProjects: created.size, updatedFarms: plan.farms.length };
}
