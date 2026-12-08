/**
 * Calcule un point (même approximatif) pour les fermes, personnes et structures qui ont un début d'adresse mais pas de
 * coordonnées, comme le fait désormais chaque création/modification. Tracé dans l'historique (origine « geocode »).
 *
 *   bun run geo:missing [--dry-run]
 */
import { and, isNull, ne, or, isNotNull } from "drizzle-orm";
import { db, pool } from "../src/db";
import { farms, persons, structures } from "../src/db/schema";
import { updateFarm } from "../src/lib/farms";
import { locate } from "../src/lib/geocode";
import { updatePerson } from "../src/lib/persons";
import { updateStructure } from "../src/lib/structures";

const dryRun = process.argv.includes("--dry-run");
const ctx = { authorId: null, origin: "geocode", note: "Localisation calculée automatiquement à partir de l'adresse connue (même partielle)." };
const hasLocation = (t: typeof farms | typeof persons) => or(isNotNull(t.postalCode), isNotNull(t.city), isNotNull(t.department), ...("address" in t ? [isNotNull(t.address)] : []));
// Structures : commune, département, ou pays étranger (point au centre du pays)
const structureHasLocation = or(isNotNull(structures.city), isNotNull(structures.department), ne(structures.country, "FR"));

const farmRows = await db.select().from(farms).where(and(isNull(farms.mergedIntoId), or(isNull(farms.lat), isNull(farms.lng)), hasLocation(farms)));
const personRows = await db.select().from(persons).where(and(or(isNull(persons.lat), isNull(persons.lng)), hasLocation(persons)));
const structureRows = await db.select().from(structures).where(and(or(isNull(structures.lat), isNull(structures.lng)), structureHasLocation));

const stats: Record<string, number> = {};
async function run(kind: string, row: { id: number; address?: string | null; postalCode?: string | null; city: string | null; department: string | null; country?: string; region?: string | null }, update: () => Promise<unknown>) {
  const found = await locate(row);
  const label = `${kind} #${row.id} « ${[row.address, row.postalCode, row.city, row.department && `(${row.department})`].filter(Boolean).join(" ")} »`;
  if (!found) {
    console.log(`${label} → introuvable`);
    stats["introuvable"] = (stats["introuvable"] ?? 0) + 1;
    return;
  }
  console.log(`${label} → ${found.geoPrecision} ${found.lat.toFixed(4)}, ${found.lng.toFixed(4)}`);
  stats[found.geoPrecision] = (stats[found.geoPrecision] ?? 0) + 1;
  if (!dryRun) await update();
}

for (const f of farmRows) await run("Ferme", f, () => updateFarm(f.id, {}, ctx));
for (const p of personRows) await run("Personne", p, () => updatePerson(p.id, {}, ctx));
for (const s of structureRows) await run("Structure", s, () => updateStructure(s.id, {}, ctx));
console.log(`\n${farmRows.length} ferme(s), ${personRows.length} personne(s), ${structureRows.length} structure(s) ${dryRun ? "(simulation, rien n'est écrit)" : "mises à jour"} :`, stats);
await pool.end();
