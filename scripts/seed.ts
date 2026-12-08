/**
 * Données de référence initiales (idempotent) : ateliers OTEX, élevages (Triple Performance), types de sol.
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
  // Thématiques de la page « Élevage » de Triple Performance (https://wiki.tripleperformance.fr/wiki/Élevage),
  // l'aviculture étant distinguée entre chair et oeufs ; les génériques servent quand le type n'est pas encore connu
  elevage: [
    "Aviculture",
    "Aviculture (chair)",
    "Aviculture (oeufs)",
    "Canards",
    "Cuniculture",
    "Polyculture élevage",
    "Production fourragère",
    "Élevage bovin",
    "Élevage bovin lait",
    "Élevage bovin viande",
    "Élevage caprin",
    "Élevage ovin",
    "Élevage ovin lait",
    "Élevage ovin viande",
    "Élevage porcin",
    "Élevage équin",
  ],
  sol: ["Argileux", "Limoneux", "Sableux", "Argilo-calcaire", "Limono-argileux", "Hydromorphe", "Superficiel / caillouteux"],
  culture: [],
  levier: [],
  label: ["Agriculture biologique", "HVE", "Label Rouge", "Label Haie"],
};

let n = 0;
for (const [category, names] of Object.entries(REFERENCE) as [TagCategory, string[]][]) {
  for (const name of names) {
    await db.insert(tags).values({ category, name, source: category === "elevage" ? "triple_performance" : "manual" }).onDuplicateKeyUpdate({ set: { name } });
    n++;
  }
}
console.log(`${n} tags de référence en base.`);
await pool.end();
