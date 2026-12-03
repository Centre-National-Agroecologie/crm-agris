/** Structures (lycées agricoles, chambres, instituts techniques, CFPPA, réseaux…). */
import { asc, eq, like } from "drizzle-orm";
import { z } from "zod";
import { db, type Executor } from "@/db";
import { structures, structureTypes } from "@/db/schema";

/** Structure existante (id) ou à créer (nom + type) */
export const structureRef = z.union([z.number().int(), z.object({ name: z.string().trim().min(1), type: z.enum(structureTypes).default("autre") })]);

export async function findOrCreateStructure(s: z.output<typeof structureRef>, q: Executor = db): Promise<number> {
  if (typeof s === "number") return s;
  await q.insert(structures).values(s).onDuplicateKeyUpdate({ set: { name: s.name } });
  const [row] = await q.select({ id: structures.id }).from(structures).where(eq(structures.name, s.name));
  return row!.id;
}

export async function searchStructures(q = "", limit = 20) {
  return db.select().from(structures).where(like(structures.name, `%${q}%`)).orderBy(asc(structures.name)).limit(limit);
}
