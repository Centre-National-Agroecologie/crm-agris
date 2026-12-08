/**
 * Vidéos en double avec leur page Triple Performance : lit l'URL de vidéo des pages du wiki (propriété
 * « A une URL de vidéo ») puis retire des fiches (fermes, personnes, projets) les vidéos déjà présentées par
 * une de leurs pages. Les ajouts de liens le font désormais d'eux-mêmes. Tracé dans l'historique.
 *
 *   bun run links:videos [--dry-run]
 */
import { pool } from "../src/db";
import { removeRedundantVideoLinks } from "../src/lib/link-preview";

const dryRun = process.argv.includes("--dry-run");
const report = await removeRedundantVideoLinks({
  dryRun,
  ctx: { authorId: null, origin: "maintenance", note: "Vidéo déjà présentée par une page Triple Performance de la fiche : seule la page est gardée." },
});
for (const r of report.removed) console.log(`${r.owner} #${r.ownerId} : ${r.title ?? r.url}`);
console.log(`\n${report.videoUrlsFound} page(s) vidéo du wiki repérée(s) ; ${report.removed.length} vidéo(s) en double ${dryRun ? "à retirer (simulation, rien n'est écrit)" : "retirée(s)"}.`);
await pool.end();
