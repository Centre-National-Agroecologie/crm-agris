/**
 * Données de référence initiales (idempotent) : ateliers OTEX, élevages courants, types de sol.
 * Les cultures et leviers seront importés depuis Triple Performance (voir README, feuille de route).
 */
import { db, pool } from "../src/db";
import { tags, type TagCategory } from "../src/db/schema";

const REFERENCE: Record<TagCategory, string[]> = {
  atelier: [
    "Grandes cultures",
    "Cultures générales",
    "Maraîchage",
    "Horticulture",
    "Viticulture",
    "Arboriculture et cultures permanentes",
    "Bovins lait",
    "Bovins viande",
    "Bovins mixte",
    "Ovins, caprins et autres herbivores",
    "Porcins",
    "Volailles",
    "Polyculture",
    "Polyélevage",
    "Polyculture-élevage",
  ],
  elevage: ["Vaches laitières", "Vaches allaitantes", "Brebis laitières", "Brebis allaitantes", "Chèvres", "Porcs", "Volailles de chair", "Poules pondeuses", "Équins", "Apiculture"],
  sol: ["Argileux", "Limoneux", "Sableux", "Argilo-calcaire", "Limono-argileux", "Hydromorphe", "Superficiel / caillouteux"],
  culture: [],
  levier: [],
  label: ["Agriculture biologique", "HVE", "Label Rouge", "Label Haie"],
};

let n = 0;
for (const [category, names] of Object.entries(REFERENCE) as [TagCategory, string[]][]) {
  for (const name of names) {
    await db.insert(tags).values({ category, name, source: "manual" }).onDuplicateKeyUpdate({ set: { name } });
    n++;
  }
}
console.log(`${n} tags de référence en base.`);
await pool.end();
