/**
 * Rattrapage des liens enregistrés avant la date de création des pages : lit cette date (API du wiki pour
 * Triple Performance, page pour les vidéos et articles), l'enregistre avec le lien et ajoute l'événement
 * « Publication » dans l'historique d'interaction de la fiche (origine « rattrapage »), comme à l'ajout d'un lien.
 * Une même URL n'est lue qu'une fois ; les pages sans date sont réessayées au lancement suivant.
 *
 *   bun run links:dates [--dry-run]
 */
import { eq, isNull } from "drizzle-orm";
import { db, pool } from "../src/db";
import { farmLinks, personLinks } from "../src/db/schema";
import { fetchPublishedAt, recordLinkPublications } from "../src/lib/link-preview";

const dryRun = process.argv.includes("--dry-run");
const CONCURRENCY = 3;
const YOUTUBE_PAUSE_MS = 2000;
const ctx = { authorId: null, origin: "rattrapage" };

const cols = (t: typeof farmLinks | typeof personLinks) => ({ id: t.id, url: t.url, kind: t.kind, title: t.title, siteName: t.siteName });
const rows = [
  ...(await db.select({ ...cols(farmLinks), ownerId: farmLinks.farmId }).from(farmLinks).where(isNull(farmLinks.publishedAt))).map((r) => ({ ...r, owner: "farm" as const })),
  ...(await db.select({ ...cols(personLinks), ownerId: personLinks.personId }).from(personLinks).where(isNull(personLinks.publishedAt))).map((r) => ({ ...r, owner: "person" as const })),
];
const urls = [...new Set(rows.map((r) => r.url))];
console.log(`${rows.length} lien(s) sans date, ${urls.length} URL distincte(s)${dryRun ? " (simulation, rien n'est écrit)" : ""}.`);

const dates = new Map<string, Date | null>();
let done = 0;
async function read(url: string) {
  const d = await fetchPublishedAt(url);
  dates.set(url, d);
  if (++done % 50 === 0) console.log(`… ${done}/${urls.length}`);
  if (!d) console.log(`sans date : ${url}`);
}
// YouTube refuse les lectures rapprochées (429) : une vidéo à la fois, avec une pause ; le reste en parallèle
const isYoutube = (url: string) => /^https?:\/\/([a-z]+\.)?(youtube\.com|youtu\.be)\//.test(url);
const queue = urls.filter((u) => !isYoutube(u));
await Promise.all([
  ...Array.from({ length: CONCURRENCY }, async () => {
    for (let url = queue.shift(); url; url = queue.shift()) await read(url);
  }),
  (async () => {
    for (const url of urls.filter(isYoutube)) {
      await read(url);
      await Bun.sleep(YOUTUBE_PAUSE_MS);
    }
  })(),
]);

let dated = 0;
let events = 0;
for (const r of rows) {
  const publishedAt = dates.get(r.url);
  if (!publishedAt) continue;
  dated++;
  if (dryRun) continue;
  const table = r.owner === "farm" ? farmLinks : personLinks;
  await db.update(table).set({ publishedAt }).where(eq(table.id, r.id));
  events += await recordLinkPublications({ type: r.owner, id: r.ownerId }, [{ ...r, publishedAt }], ctx);
}
console.log(
  `\n${dated}/${rows.length} lien(s) datés (${[...dates.values()].filter(Boolean).length}/${urls.length} URL)` +
    (dryRun ? "." : `, ${events} événement(s) « Publication » ajouté(s).`),
);
await pool.end();
