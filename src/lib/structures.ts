/**
 * Structures (lycées agricoles, chambres, instituts techniques, CFPPA, réseaux…) auxquelles sont rattachés
 * des personnes (conseillers, agriculteurs) et des fermes. Les liens se font depuis l'une ou l'autre fiche.
 */
import { and, asc, eq, inArray, isNotNull, like, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, type Executor } from "@/db";
import { farmStructures, persons, personStructures, structures, structureTypes } from "@/db/schema";
import { diff, listEvents, recordEvent, type Subject } from "./history";
import { emptyToNull } from "./normalize";
import { geoPrecisions, inheritsFarmLocation } from "./geo-rules";
import { completeLocation } from "./geocode";
import { countryField } from "./country-field";

type Ctx = { authorId: number | null; origin?: string };

export const STRUCTURE_TYPE_LABELS: Record<(typeof structureTypes)[number], string> = {
  lycee_agricole: "Lycée agricole",
  chambre_agriculture: "Chambre d'agriculture",
  institut_technique: "Institut technique",
  cfppa: "CFPPA",
  reseau: "Réseau",
  cooperative: "Coopérative",
  association: "Association",
  entreprise: "Entreprise",
  autre: "Autre",
};

/** Structure existante (id) ou à créer (nom + type) */
export const structureRef = z.union([z.number().int(), z.object({ name: z.string().trim().min(1), type: z.enum(structureTypes).default("autre") })]);

export async function findOrCreateStructure(s: z.output<typeof structureRef>, q: Executor = db): Promise<number> {
  if (typeof s === "number") return s;
  const [existing] = await q.select({ id: structures.id }).from(structures).where(eq(structures.name, s.name));
  if (existing) return existing.id;
  const [res] = await q.insert(structures).values(s);
  await recordEvent({ subjects: [{ type: "structure", id: res.insertId }], kind: "created", text: null }, q);
  return res.insertId;
}

const personCount = sql<number>`(select count(*) from person_structures ps where ps.structure_id = ${structures.id})`;
const farmCount = sql<number>`(select count(*) from farm_structures fs where fs.structure_id = ${structures.id})`;
export async function searchStructures(q = "", limit = 20, type?: (typeof structureTypes)[number]) {
  const rows = await db
    .select({
      id: structures.id,
      name: structures.name,
      type: structures.type,
      city: structures.city,
      department: structures.department,
      country: structures.country,
      region: structures.region,
      website: structures.website,
      lat: structures.lat,
      lng: structures.lng,
      geoPrecision: structures.geoPrecision,
      personCount,
      farmCount,
    })
    .from(structures)
    .where(and(q ? or(like(structures.name, `%${q}%`), like(structures.city, `%${q}%`)) : undefined, type ? eq(structures.type, type) : undefined))
    .orderBy(asc(structures.name))
    .limit(limit);
  const fromPerson = await firstLocatedPersons(rows.filter(inheritsFarmLocation).map((r) => r.id));
  return rows.map((r) => {
    const p = fromPerson.get(r.id);
    return { ...r, personCount: Number(r.personCount), farmCount: Number(r.farmCount), ...(p && { lat: p.lat, lng: p.lng, geoPrecision: "personne" as const, place: p.place }) };
  });
}

/**
 * Structure sans localisation propre (aucun point, ou seulement le chef-lieu du département, la région, le pays) :
 * sur la carte et dans la liste, elle prend le point et le lieu de la première personne rattachée qui a un point
 * (la plus ancienne fiche). Calculé à la lecture : rien à resynchroniser quand une personne bouge.
 */
async function firstLocatedPersons(structureIds: number[]) {
  const out = new Map<number, { lat: number; lng: number; place: { city: string | null; department: string | null; country: string; region: string | null } }>();
  if (!structureIds.length) return out;
  const rows = await db
    .select({ structureId: personStructures.structureId, lat: persons.lat, lng: persons.lng, city: persons.city, department: persons.department, country: persons.country, region: persons.region })
    .from(personStructures)
    .innerJoin(persons, eq(persons.id, personStructures.personId))
    .where(and(inArray(personStructures.structureId, structureIds), isNotNull(persons.lat), isNotNull(persons.lng)))
    .orderBy(asc(persons.id));
  for (const { structureId, lat, lng, ...place } of rows) if (!out.has(structureId)) out.set(structureId, { lat: lat!, lng: lng!, place });
  return out;
}

export async function getStructure(id: number) {
  const structure = await db.query.structures.findFirst({
    where: eq(structures.id, id),
    with: { persons: { with: { person: true } }, farms: { with: { farm: true } } },
  });
  if (!structure) return null;
  return { ...structure, history: await listEvents({ type: "structure", id }) };
}

export const structureCreateSchema = z.object({
  name: z.string().trim().min(1, "Le nom est obligatoire"),
  type: z.enum(structureTypes).default("autre"),
  description: z.string().optional(),
  website: z.string().optional(),
  city: z.string().optional(),
  /** Code département (France) ; chaîne vide pour l'effacer */
  department: z.union([z.literal(""), z.string().regex(/^(\d{2}|2A|2B|97\d)$/, "Département invalide (ex. 35, 2A, 974)")]).optional(),
  /** Pays (code ISO ou nom), France par défaut */
  country: countryField.optional(),
  /** Hors de France : région, province ou État */
  region: z.string().optional(),
  /** Point précis (sinon calculé à partir de la commune, du département ou du pays) */
  lat: z.number().optional(),
  lng: z.number().optional(),
  geoPrecision: z.enum(geoPrecisions).optional(),
});

export async function createStructure(input: z.input<typeof structureCreateSchema>, ctx: Ctx & { note?: string }) {
  const data = structureCreateSchema.parse(input);
  const [existing] = await db.select({ id: structures.id }).from(structures).where(eq(structures.name, data.name));
  if (existing) return { id: existing.id, existing: true };
  const values = emptyToNull(data);
  Object.assign(values, await completeLocation(null, values));
  const [res] = await db.insert(structures).values(values);
  await recordEvent({ subjects: [{ type: "structure", id: res.insertId }], kind: "created", text: ctx.note ?? null, ...ctx });
  return { id: res.insertId, existing: false };
}

export const structureUpdateSchema = structureCreateSchema.partial().extend({
  // Sans défaut : `.partial()` conserverait le `.default("autre")` et écraserait le type à chaque modification
  type: z.enum(structureTypes).optional(),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
  geoPrecision: z.enum(geoPrecisions).nullable().optional(),
  addPersonIds: z.array(z.number().int()).optional(),
  removePersonIds: z.array(z.number().int()).optional(),
  addFarmIds: z.array(z.number().int()).optional(),
  removeFarmIds: z.array(z.number().int()).optional(),
});

export async function updateStructure(id: number, input: z.input<typeof structureUpdateSchema>, ctx: Ctx & { note?: string }) {
  const { addPersonIds = [], removePersonIds = [], addFarmIds = [], removeFarmIds = [], ...fields } = structureUpdateSchema.parse(input);
  const [current] = await db.select().from(structures).where(eq(structures.id, id));
  if (!current) throw new Error(`Structure #${id} introuvable`);
  const values: Record<string, unknown> = emptyToNull(fields);
  // Le département ne vaut qu'en France, la région qu'ailleurs
  if (fields.country && fields.country !== "FR") values.department = null;
  if (fields.country === "FR") values.region = null;
  // Géocodage hors transaction (appel réseau) : point recalculé si la localisation change
  Object.assign(values, await completeLocation(current, values));
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(structures).where(eq(structures.id, id));
    if (!before) throw new Error(`Structure #${id} introuvable`);
    const changes = diff(before, values);
    if (Object.keys(changes).length) await tx.update(structures).set(values).where(eq(structures.id, id));
    for (const personId of addPersonIds) {
      await tx.insert(personStructures).values({ personId, structureId: id }).onDuplicateKeyUpdate({ set: { personId } });
    }
    if (removePersonIds.length) await tx.delete(personStructures).where(and(eq(personStructures.structureId, id), inArray(personStructures.personId, removePersonIds)));
    for (const farmId of addFarmIds) {
      await tx.insert(farmStructures).values({ farmId, structureId: id }).onDuplicateKeyUpdate({ set: { farmId } });
    }
    if (removeFarmIds.length) await tx.delete(farmStructures).where(and(eq(farmStructures.structureId, id), inArray(farmStructures.farmId, removeFarmIds)));

    const linked = [...addPersonIds, ...removePersonIds].map((pid): Subject => ({ type: "person", id: pid }));
    const linkedFarms = [...addFarmIds, ...removeFarmIds].map((fid): Subject => ({ type: "farm", id: fid }));
    if (Object.keys(changes).length || linked.length || linkedFarms.length) {
      await recordEvent(
        {
          // L'événement apparaît aussi dans l'historique des personnes et fermes rattachées ou détachées
          subjects: [{ type: "structure", id }, ...linked, ...linkedFarms],
          kind: "updated",
          text: ctx.note ?? null,
          data: { changes, addedPersonIds: addPersonIds, removedPersonIds: removePersonIds, addedFarmIds: addFarmIds, removedFarmIds: removeFarmIds },
          authorId: ctx.authorId,
          origin: ctx.origin,
        },
        tx,
      );
    }
    return { changes, addedPersonIds: addPersonIds, removedPersonIds: removePersonIds, addedFarmIds: addFarmIds, removedFarmIds: removeFarmIds };
  });
}
