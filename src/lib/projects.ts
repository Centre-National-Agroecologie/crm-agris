/** Projets sur lesquels on a travaillé avec des fermes et des personnes. */
import { asc, eq, like } from "drizzle-orm";
import { db, type Executor } from "@/db";
import { projects } from "@/db/schema";

/** Renvoie l'id d'un projet existant (id ou nom exact, casse ignorée par MySQL) ou le crée. */
export async function findOrCreateProject(p: number | string, q: Executor = db): Promise<number> {
  if (typeof p === "number") return p;
  const [existing] = await q.select({ id: projects.id }).from(projects).where(eq(projects.name, p));
  if (existing) return existing.id;
  const [res] = await q.insert(projects).values({ name: p });
  return res.insertId;
}

export async function searchProjects(q = "") {
  return db.select().from(projects).where(like(projects.name, `%${q}%`)).orderBy(asc(projects.name)).limit(50);
}
