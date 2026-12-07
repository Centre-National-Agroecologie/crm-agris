/**
 * Aperçu des liens (titre, description, illustration, favicon) : lu une fois, à l'ajout du lien, puis stocké
 * avec le lien (farm_links, person_links). Les URL sont saisies par les utilisateurs : on refuse les adresses du réseau interne,
 * on suit au plus 3 redirections (chacune revérifiée) et on limite durée et taille de la réponse.
 */
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { db, type Executor } from "@/db";
import { farmLinks, personLinks } from "@/db/schema";
import { detectLinkKind, isPrivateAddress, parseLinkPreview, type LinkKind, type LinkPreview } from "./link-rules";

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
  // La description n'est pas dans l'oEmbed : on la prend dans la page si elle est servie
  let description: string | null = null;
  try {
    const page = parseLinkPreview((await safeFetchText(url)).text, url);
    if (page.description && !/^Profitez des vidéos et de la musique/.test(page.description)) description = page.description;
  } catch {
    /* description facultative */
  }
  return {
    title: o.title ?? null,
    description: description ?? (o.author_name ? `Vidéo de ${o.author_name}` : null),
    imageUrl: o.thumbnail_url?.replace(/^http:/, "https:") ?? null,
    siteName: "YouTube",
    faviconUrl: "https://www.youtube.com/favicon.ico",
  };
}

/** Aperçu d'un lien, ou null si la page est inaccessible (le lien est enregistré quand même) */
export async function fetchLinkPreview(url: string): Promise<LinkPreview | null> {
  try {
    const yt = await youtubePreview(url).catch(() => null);
    if (yt) return yt;
    const { text, url: finalUrl, contentType } = await safeFetchText(url);
    if (!contentType.includes("html")) return null;
    return parseLinkPreview(text, finalUrl);
  } catch (e) {
    console.warn(`Aperçu de lien impossible (${url}) :`, (e as Error).message);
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

const RETRY_AFTER_MS = 24 * 3600_000;

/** Tables de liens (mêmes colonnes d'aperçu) */
const LINK_TABLES = { farm: farmLinks, person: personLinks } as const;
export type LinkOwner = keyof typeof LINK_TABLES;

type LinkRow = { id: number; url: string; title: string | null; previewFetchedAt: Date | null };

/** Le lien doit-il être (re)lu ? Jamais lu, ou lu sans succès il y a plus d'un jour */
export function needsPreview(l: Pick<LinkRow, "title" | "previewFetchedAt">, now = Date.now()): boolean {
  if (!l.previewFetchedAt) return true;
  return !l.title && now - l.previewFetchedAt.getTime() > RETRY_AFTER_MS;
}

/** Aperçu d'une URL : celui déjà en cache (lien d'une ferme ou d'une personne), sinon lu sur la page */
export async function cachedPreviewFields(url: string, q: Executor = db) {
  for (const t of Object.values(LINK_TABLES)) {
    const [cached] = await q
      .select({ title: t.title, description: t.description, imageUrl: t.imageUrl, siteName: t.siteName, faviconUrl: t.faviconUrl, previewFetchedAt: t.previewFetchedAt })
      .from(t)
      .where(and(eq(t.url, url), isNotNull(t.title)))
      .orderBy(desc(t.previewFetchedAt))
      .limit(1);
    if (cached) return cached;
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

/** Liens à enregistrer : type déduit de l'URL s'il n'est pas donné, aperçu (cache ou page) */
export async function withPreviews<L extends { url: string; kind?: LinkKind }>(links: L[]) {
  return Promise.all(links.map(async (l) => ({ ...l, kind: l.kind ?? detectLinkKind(l.url), ...(await cachedPreviewFields(l.url)) })));
}
