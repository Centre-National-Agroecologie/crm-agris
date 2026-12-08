/**
 * Réaligne les projets des fermes ayant des liens Triple Performance sur l'attribut du wiki « A été créé dans le
 * cadre du projet » (https://wiki.tripleperformance.fr/index.php?title=Attribut:A_été_créé_dans_le_cadre_du_projet) :
 *  1. retire à ces fermes les projets qui existent dans le wiki (Sol Couvert…), pas les autres (AF4EU…) ;
 *  2. rattache chaque ferme aux projets indiqués par l'attribut de ses pages, en créant les projets manquants.
 * Seuls les écarts sont écrits (une ferme déjà conforme n'est pas touchée), tracés dans l'historique de modification
 * (origine « tripleperformance »). Relançable à volonté.
 *
 *   bun run tp:projects [--dry-run]
 */
import { pool } from "../src/db";
import { applyTripleperformancePlan, planTripleperformanceProjects } from "../src/lib/tripleperformance";

const dryRun = process.argv.includes("--dry-run");
const plan = await planTripleperformanceProjects();
const names = (l: { name: string }[]) => l.map((p) => p.name).join(", ");

console.log(`${plan.attributePages} page(s) du wiki avec l'attribut ; ${plan.farmsWithLinks} ferme(s) avec un lien Triple Performance.`);
console.log(`Projets du CRM présents dans le wiki (retirés s'ils ne sont pas justifiés) : ${names(plan.tripleperformanceProjects) || "aucun"}`);
console.log(`Projets à créer (${plan.createProjects.length}) : ${plan.createProjects.join(", ") || "aucun"}\n`);
for (const f of plan.farms) {
  console.log(`#${f.farmId} ${f.name}${f.remove.length ? ` | retirés : ${names(f.remove)}` : ""}${f.add.length ? ` | ajoutés : ${names(f.add)}` : ""}`);
}
const removed = plan.farms.reduce((n, f) => n + f.remove.length, 0);
const added = plan.farms.reduce((n, f) => n + f.add.length, 0);
console.log(`\n${plan.farms.length} ferme(s) à modifier : ${removed} rattachement(s) retiré(s), ${added} ajouté(s).`);

if (dryRun) console.log("Simulation : rien n'est écrit.");
else {
  const res = await applyTripleperformancePlan(plan, {
    authorId: null,
    origin: "tripleperformance",
    note: "Projets réalignés sur l'attribut Triple Performance « A été créé dans le cadre du projet »",
  });
  console.log(`${res.createdProjects} projet(s) créé(s), ${res.updatedFarms} ferme(s) mise(s) à jour.`);
}
await pool.end();
