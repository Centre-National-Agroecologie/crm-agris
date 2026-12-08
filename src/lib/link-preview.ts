/**
 * Aperçu des liens (titre, description, illustration, favicon) : lu une fois, à l'ajout du lien, puis stocké
 * avec le lien (farm_links, person_links, project_links). Les URL sont saisies par les utilisateurs : on refuse les adresses du réseau interne,
 * on suit au plus 3 redirections (chacune revérifiée) et on limite durée et taille de la réponse.
 */
import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db, type Executor } from "@/db";
import { farmLinks, historyEvents, historySubjects, personLinks, projectLinks } from "@/db/schema";
import { recordEvent, type Subject } from "./history";
import {
  dedupeVideoLinks,
  detectLinkKind,
  googleWorkspacePreview,
  isPrivateAddress,
  needsPreview,
  parseLinkPreview,
  parsePublishedDate,
  publicationText,
  tripleperformanceTitle,
  validDate,
  type LinkKind,
  type LinkPreview,
} from "./link-rules";

const TIMEOUT_MS = 6000;
const MAX_BYTES = 1_500_000;
const USER_AGENT = "Mozilla/5.0 (compatible; CRM-Agris/1.0; aperçu de lien)";

async function assertPublicUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Protocole non autorisé");
  const addresses = await Bun.dns.lookup(url.hostname.replace(/^\[|\]$/g, ""), {});
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) throw new Error("Adresse interne refusée");
  return url;
}

/** GET avec redirections vérifiées une à une ; renvoie le texte (tronqué) et l'URL finale */
async function safeFetchText(raw: string): Promise<{ text: string; url: string; contentType: string }> {
  let url = await assertPublicUrl(raw);
  for (let hop = 0; hop <= 3; hop++) {
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.5", "accept-language": "fr,en;q=0.8" },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = await assertPublicUrl(new URL(res.headers.get("location")!, url).toString());
      continue;
    }
    if (!res.ok || !res.body) throw new Error(`Réponse ${res.status}`);
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    await reader.cancel().catch(() => {});
    return { text: new TextDecoder().decode(Buffer.concat(chunks)), url: url.toString(), contentType: res.headers.get("content-type") ?? "" };
  }
  throw new Error("Trop de redirections");
}

/** YouTube ne sert pas toujours ses balises OpenGraph (page de consentement) : on passe par son oEmbed */
async function youtubePreview(url: string): Promise<LinkPreview | null> {
  const host = new URL(url).hostname.replace(/^www\.|^m\./, "");
  if (host !== "youtube.com" && host !== "youtu.be") return null;
  const { text } = await safeFetchText(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`);
  const o = JSON.parse(text) as { title?: string; author_name?: string; thumbnail_url?: string };
  // La description et la date de mise en ligne ne sont pas dans l'oEmbed : on les prend dans la page si elle est servie
  let description: string | null = null;
  let publishedAt: Date | null = null;
  try {
    const html = (await safeFetchText(url)).text;
    const page = parseLinkPreview(html, url);
    if (page.description && !/^Profitez des vidéos et de la musique/.test(page.description)) description = page.description;
    publishedAt = parsePublishedDate(html);
  } catch {
    /* description et date facultatives */
  }
  return {
    title: o.title ?? null,
    description: description ?? (o.author_name ? `Vidéo de ${o.author_name}` : null),
    imageUrl: o.thumbnail_url?.replace(/^http:/, "https:") ?? null,
    siteName: "YouTube",
    faviconUrl: "https://www.youtube.com/favicon.ico",
    publishedAt,
  };
}

/** Date de création d'une page Triple Performance : première révision, lue dans l'API du wiki (MediaWiki) */
async function tripleperformanceCreation(url: string): Promise<Date | null> {
  const title = tripleperformanceTitle(url);
  if (!title) return null;
  const api = new URL("/api.php", url);
  api.search = new URLSearchParams({ action: "query", prop: "revisions", rvlimit: "1", rvdir: "newer", rvprop: "timestamp", titles: title, format: "json", formatversion: "2", redirects: "1" }).toString();
  const { text } = await safeFetchText(api.toString());
  const data = JSON.parse(text) as { query?: { pages?: { revisions?: { timestamp?: string }[] }[] } };
  return validDate(data.query?.pages?.[0]?.revisions?.[0]?.timestamp);
}

const VIDEO_PROPERTY = "A une URL de vidéo";

/**
 * Pages Triple Performance de vidéos : URL de la vidéo présentée (propriété sémantique « A une URL de vidéo »),
 * lue par lots dans l'API ask du wiki. Clé : titre de page (espaces), absente si la page n'est pas une vidéo.
 */
export async function tripleperformanceVideoUrls(titles: string[], wiki = "https://wiki.tripleperformance.fr"): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  // Lots de 10 : au-delà de ~16 conditions, le wiki refuse la requête (« restrictions sur la taille ou la profondeur »)
  for (let i = 0; i < titles.length; i += 10) {
    const batch = titles.slice(i, i + 10);
    const api = new URL("/api.php", wiki);
    // [[A||B||C]] : pages A, B ou C ; les caractères spéciaux de SMW dans les titres ([ ] |) n'existent pas en MediaWiki
    api.search = new URLSearchParams({ action: "ask", api_version: "3", format: "json", query: `[[${batch.join("||")}]]|?${VIDEO_PROPERTY}|limit=${batch.length}` }).toString();
    const { text } = await safeFetchText(api.toString());
    const data = JSON.parse(text) as { query?: { results?: Record<string, { printouts?: Record<string, string[]>; fulltext?: string }>[] | Record<string, unknown> } };
    if (!Array.isArray(data.query?.results)) throw new Error(`Requête refusée par le wiki : ${text.slice(0, 200)}`);
    const results = data.query.results;
    for (const r of results as Record<string, { printouts?: Record<string, string[]>; fulltext?: string }>[]) {
      for (const [title, page] of Object.entries(r)) {
        const video = page.printouts?.[VIDEO_PROPERTY]?.[0];
        if (video) out.set(page.fulltext ?? title, video);
      }
    }
  }
  return out;
}

async function tripleperformanceVideo(url: string): Promise<string | null> {
  const title = tripleperformanceTitle(url);
  if (!title) return null;
  return (await tripleperformanceVideoUrls([title], new URL(url).origin)).get(title) ?? null;
}

/** Aperçu d'un lien, ou null si la page est inaccessible (le lien est enregistré quand même) */
export async function fetchLinkPreview(url: string): Promise<LinkPreview | null> {
  const google = googleWorkspacePreview(url);
  if (google) return google;
  try {
    const yt = await youtubePreview(url).catch(() => null);
    if (yt) return yt;
    const { text, url: finalUrl, contentType } = await safeFetchText(url);
    if (!contentType.includes("html")) return null;
    const preview = parseLinkPreview(text, finalUrl);
    const [created, videoUrl] = await Promise.all([tripleperformanceCreation(finalUrl).catch(() => null), tripleperformanceVideo(finalUrl).catch(() => null)]);
    return { ...preview, ...(created ? { publishedAt: created } : {}), ...(videoUrl ? { videoUrl } : {}) };
  } catch (e) {
    console.warn(`Aperçu de lien impossible (${url}) :`, (e as Error).message);
    return null;
  }
}

/** Date de création de la page seule (aperçu déjà connu, lu avant que la date soit enregistrée) */
export async function fetchPublishedAt(url: string): Promise<Date | null> {
  try {
    const created = await tripleperformanceCreation(url).catch(() => null);
    if (created) return created;
    const { text, contentType } = await safeFetchText(url);
    return contentType.includes("html") ? parsePublishedDate(text) : null;
  } catch {
    return null;
  }
}

/** Champs à enregistrer avec un lien : aperçu + date de lecture (même en cas d'échec, pour ne pas réessayer en boucle) */
export async function linkPreviewFields(url: string) {
  const p = await fetchLinkPreview(url);
  return { ...(p ?? {}), previewFetchedAt: new Date() };
}

// ---------------------------------------------------------------------------
// Cache : l'aperçu est stocké avec le lien (farm_links). Une même URL n'est lue qu'une fois ;
// les liens sans aperçu sont recalculés (au plus une tentative par jour en cas d'échec).
// ---------------------------------------------------------------------------

/** Tables de liens (mêmes colonnes d'aperçu) */
const LINK_TABLES = { farm: farmLinks, person: personLinks, project: projectLinks } as const;
export type LinkOwner = keyof typeof LINK_TABLES;
const ownerColumn = (owner: LinkOwner) => (owner === "farm" ? farmLinks.farmId : owner === "person" ? personLinks.personId : projectLinks.projectId);

/**
 * Nouveaux liens d'une fiche, sans les vidéos déjà présentées par une page Triple Performance de la fiche ;
 * `removeIds` : vidéos existantes que les pages ajoutées rendent redondantes (à supprimer avec les liens retirés).
 */
export async function withoutRedundantVideos<L extends { url: string; kind: LinkKind; videoUrl?: string | null }>(owner: LinkOwner, ownerId: number | null, links: L[], q: Executor = db) {
  if (!links.length) return { links, skipped: [] as L[], removeIds: [] as number[] };
  const t = LINK_TABLES[owner];
  const existing = ownerId == null ? [] : await q.select({ id: t.id, url: t.url, kind: t.kind, videoUrl: t.videoUrl }).from(t).where(eq(ownerColumn(owner), ownerId));
  return dedupeVideoLinks(links, existing);
}

type LinkRow = { id: number; url: string; title: string | null; previewFetchedAt: Date | null };


/** Aperçu d'une URL : celui déjà en cache (lien d'une ferme ou d'une personne), sinon lu sur la page */
export async function cachedPreviewFields(url: string, q: Executor = db) {
  for (const t of Object.values(LINK_TABLES)) {
    const [cached] = await q
      .select({ title: t.title, description: t.description, imageUrl: t.imageUrl, siteName: t.siteName, faviconUrl: t.faviconUrl, publishedAt: t.publishedAt, videoUrl: t.videoUrl, previewFetchedAt: t.previewFetchedAt })
      .from(t)
      .where(and(eq(t.url, url), isNotNull(t.title)))
      .orderBy(desc(t.previewFetchedAt))
      .limit(1);
    if (cached) {
      // Aperçus lus avant l'enregistrement de la date ou de la vidéo : complétés
      const publishedAt = cached.publishedAt ?? (await fetchPublishedAt(url));
      const videoUrl = cached.videoUrl ?? (detectLinkKind(url) === "triple_performance" ? await tripleperformanceVideo(url).catch(() => null) : null);
      return { ...cached, publishedAt, videoUrl };
    }
  }
  return linkPreviewFields(url);
}

/** Calcule et enregistre l'aperçu des liens qui n'en ont pas encore ; renvoie les ids mis à jour */
export async function refreshMissingPreviews(links: LinkRow[], owner: LinkOwner = "farm"): Promise<number[]> {
  const t = LINK_TABLES[owner];
  const todo = links.filter((l) => needsPreview(l));
  await Promise.all(
    todo.map(async (l) => {
      const fields = await cachedPreviewFields(l.url);
      await db.update(t).set(fields).where(eq(t.id, l.id));
    }),
  );
  return todo.map((l) => l.id);
}

/** Tous les liens sans aperçu, fermes et personnes (rattrapage en ligne de commande) */
export async function refreshAllMissingPreviews() {
  const updated: number[] = [];
  for (const [owner, t] of Object.entries(LINK_TABLES) as [LinkOwner, (typeof LINK_TABLES)[LinkOwner]][]) {
    const rows = await db.select({ id: t.id, url: t.url, title: t.title, previewFetchedAt: t.previewFetchedAt }).from(t);
    updated.push(...(await refreshMissingPreviews(rows, owner)));
  }
  return updated;
}

/**
 * Liens à enregistrer : type déduit de l'URL s'il n'est pas donné, aperçu (cache ou page).
 * Lien Google Drive (page privée, titre générique) : le libellé saisi devient le titre.
 */
export async function withPreviews<L extends { url: string; kind?: LinkKind; label?: string }>(links: L[]) {
  return Promise.all(
    links.map(async (l) => {
      const google = googleWorkspacePreview(l.url);
      const preview = google ? { ...google, title: l.label?.trim() || google.title, previewFetchedAt: new Date() } : await cachedPreviewFields(l.url);
      return { ...l, kind: l.kind ?? detectLinkKind(l.url), ...preview };
    }),
  );
}

/**
 * Historique d'interaction : pour chaque lien ajouté dont la page est datée, un événement « Publication » à la date
 * de création de la page (vidéo mise en ligne, page Triple Performance créée…). Pas de doublon pour une même URL.
 */
export async function recordLinkPublications(
  subject: Subject,
  links: { url: string; kind: LinkKind; title?: string | null; siteName?: string | null; publishedAt?: Date | null }[],
  ctx: { authorId?: number | null; origin?: string },
  q: Executor = db,
) {
  let n = 0;
  for (const l of links) {
    if (!l.publishedAt) continue;
    const [already] = await q
      .select({ id: historyEvents.id })
      .from(historyEvents)
      .innerJoin(historySubjects, eq(historySubjects.eventId, historyEvents.id))
      .where(
        and(
          eq(historyEvents.kind, "publication"),
          eq(historySubjects.subjectType, subject.type),
          eq(historySubjects.subjectId, subject.id),
          sql`json_unquote(json_extract(${historyEvents.data}, '$.url')) = ${l.url}`,
        ),
      )
      .limit(1);
    if (already) continue;
    await recordEvent(
      {
        subjects: [subject],
        kind: "publication",
        text: publicationText({ url: l.url, kind: l.kind, title: l.title ?? null, siteName: l.siteName ?? null }),
        data: { url: l.url },
        occurredAt: l.publishedAt,
        authorId: ctx.authorId ?? null,
        origin: ctx.origin,
      },
      q,
    );
    n++;
  }
  return n;
}

/**
 * Rattrapage : lit l'URL de vidéo des pages Triple Performance qui n'en ont pas, puis retire de chaque fiche
 * les vidéos déjà présentées par une de ses pages (tracé dans l'historique de la fiche).
 */
export async function removeRedundantVideoLinks(opts: { dryRun?: boolean; ctx: { authorId: number | null; origin: string; note: string } }) {
  const report = { videoUrlsFound: 0, removed: [] as { owner: LinkOwner; ownerId: number; url: string; title: string | null }[] };
  for (const owner of Object.keys(LINK_TABLES) as LinkOwner[]) {
    const t = LINK_TABLES[owner];
    const col = ownerColumn(owner);
    const pages = await db.select({ id: t.id, url: t.url }).from(t).where(and(eq(t.kind, "triple_performance"), isNull(t.videoUrl)));
    const titles = new Map(pages.map((p) => [p.id, tripleperformanceTitle(p.url)]));
    const videos = await tripleperformanceVideoUrls([...new Set([...titles.values()].filter((x): x is string => !!x))]);
    for (const p of pages) {
      const videoUrl = videos.get(titles.get(p.id) ?? "");
      if (!videoUrl) continue;
      report.videoUrlsFound++;
      if (!opts.dryRun) await db.update(t).set({ videoUrl }).where(eq(t.id, p.id));
      else Object.assign(p, { videoUrl });
    }
    const dryVideoUrls = new Map(pages.map((p) => [p.id, (p as { videoUrl?: string }).videoUrl]));
    const rows = (await db.select({ id: t.id, ownerId: col, url: t.url, kind: t.kind, title: t.title, videoUrl: t.videoUrl }).from(t)).map((r) => ({ ...r, videoUrl: r.videoUrl ?? dryVideoUrls.get(r.id) ?? null }));
    const byOwner = Map.groupBy(rows, (r) => r.ownerId);
    for (const [ownerId, links] of byOwner) {
      const { removeIds } = dedupeVideoLinks([], links);
      if (!removeIds.length) continue;
      const removed = links.filter((l) => removeIds.includes(l.id)).map(({ url, title }) => ({ url, title }));
      report.removed.push(...removed.map((r) => ({ owner, ownerId, ...r })));
      if (opts.dryRun) continue;
      await db.transaction(async (tx) => {
        await tx.delete(t).where(inArray(t.id, removeIds));
        await recordEvent({ subjects: [{ type: owner, id: ownerId }], kind: "updated", text: opts.ctx.note, data: { removedLinks: removed }, authorId: opts.ctx.authorId, origin: opts.ctx.origin }, tx);
      });
    }
  }
  return report;
}
