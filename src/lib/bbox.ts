/**
 * Zone rectangulaire de la carte (« recherche par la carte ») : sud, ouest, nord, est en degrés décimaux.
 * Dans l'URL : `bbox=sud,ouest,nord,est` ; via le MCP : tableau de 4 nombres ; ou objet déjà lu (réutilisation de filtres).
 */
import { z } from "zod";

export type BBox = { south: number; west: number; north: number; east: number };

export function parseBBox(value: string | readonly number[] | BBox): BBox | null {
  const parts =
    typeof value === "string"
      ? value.split(",").map((s) => (s.trim() === "" ? NaN : Number(s)))
      : "south" in value
        ? [value.south, value.west, value.north, value.east]
        : [...value];
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [south, west, north, east] = parts as [number, number, number, number];
  if (south > north || west > east || south < -90 || north > 90) return null;
  return { south, west, north, east };
}

/** Pour l'URL : 5 décimales (~1 m), suffisant et lisible */
export function formatBBox(b: BBox): string {
  return [b.south, b.west, b.north, b.east].map((n) => Number(n.toFixed(5))).join(",");
}

export const bboxSchema = z
  .union([z.string(), z.array(z.number()).length(4), z.object({ south: z.number(), west: z.number(), north: z.number(), east: z.number() })])
  .transform((v, ctx) => {
    const b = parseBBox(v);
    if (!b) ctx.addIssue({ code: "custom", message: "Zone invalide : attendu sud,ouest,nord,est" });
    return b ?? z.NEVER;
  });
