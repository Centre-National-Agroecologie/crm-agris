/**
 * Calcule l'aperçu (OpenGraph) des liens qui n'en ont pas encore : liens antérieurs à cette fonctionnalité,
 * ou dont la page était inaccessible (nouvel essai après un jour). Les fiches le font aussi à l'affichage.
 *
 *   bun run links:preview
 */
import { pool } from "../src/db";
import { refreshAllMissingPreviews } from "../src/lib/link-preview";

const ids = await refreshAllMissingPreviews();
console.log(`${ids.length} lien(s) mis à jour.`);
await pool.end();
