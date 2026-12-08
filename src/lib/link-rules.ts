/**
 * Liens des fermes (fonctions pures, testées) : type de lien déduit de l'URL, lecture de l'aperçu OpenGraph
 * dans le HTML, et détection des adresses réseau internes (à ne jamais aller chercher côté serveur).
 */
import type { linkKinds } from "@/db/schema";

export type LinkKind = (typeof linkKinds)[number];

export type LinkPreview = {
  title: string | null;
  description: string | null;
  imageUrl: string | null;
  siteName: string | null;
  faviconUrl: string | null;
  /** Date de création ou de publication de la page (vidéo mise en ligne, article, page Triple Performance) */
  publishedAt: Date | null;
};

/** Type de lien d'après le domaine (plus besoin de le choisir à la saisie) */
export function detectLinkKind(url: string): LinkKind {
  let host: string;
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "other";
  }
  if (host === "tripleperformance.fr" || host.endsWith(".tripleperformance.fr")) return "triple_performance";
  if (/(^|\.)(youtube\.com|youtu\.be|vimeo\.com|dailymotion\.com|peertube\.[a-z.]+)$/.test(host)) return "video";
  return "other";
}

/** Domaine affiché sous la carte du lien */
export function displayDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Entités nommées courantes dans les métadonnées des pages (les autres sont rares : laissées telles quelles) */
const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  mdash: "—", ndash: "–", hellip: "…", laquo: "«", raquo: "»", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  bull: "•", middot: "·", deg: "°", euro: "€", copy: "©", reg: "®", trade: "™", times: "×",
  agrave: "à", acirc: "â", auml: "ä", ccedil: "ç", eacute: "é", egrave: "è", ecirc: "ê", euml: "ë", icirc: "î", iuml: "ï",
  ocirc: "ô", ouml: "ö", ugrave: "ù", ucirc: "û", uuml: "ü", oelig: "œ", aelig: "æ",
  Agrave: "À", Ccedil: "Ç", Eacute: "É", Egrave: "È", Ecirc: "Ê", Ocirc: "Ô", OElig: "Œ",
};
export function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Attributs d'une balise HTML (<meta …>, <link …>) */
function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    out[m[1]!.toLowerCase()] = decodeEntities(m[3] ?? m[4] ?? m[5] ?? "");
  }
  return out;
}

/**
 * Texte affiché : entités décodées une seconde fois (LinkedIn et d'autres encodent deux fois : `&amp;#39;` devient
 * `&#39;` après la lecture de l'attribut), espaces normalisés, longueur limitée.
 */
export const cleanText = (s: string | undefined | null, max: number) => {
  const t = s && decodeEntities(s).replace(/\s+/g, " ").trim();
  return t ? (t.length > max ? `${t.slice(0, max - 1)}…` : t) : null;
};

/** URL absolue en https uniquement (une image http serait bloquée dans une page https) */
function absoluteHttps(href: string | undefined, base: string): string | null {
  if (!href) return null;
  try {
    const u = new URL(href, base);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Aperçu d'une page : OpenGraph, sinon Twitter Card, sinon <title> et meta description */
export function parseLinkPreview(html: string, pageUrl: string): LinkPreview {
  const head = html.slice(0, 300_000); // les métadonnées sont dans l'en-tête
  const meta = new Map<string, string>();
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attributes(m[0]);
    const key = (a.property ?? a.name ?? "").toLowerCase();
    if (key && a.content && !meta.has(key)) meta.set(key, a.content); // première occurrence (og:image la plus grande en général)
  }
  let favicon: string | undefined;
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const a = attributes(m[0]);
    const rel = (a.rel ?? "").toLowerCase().split(/\s+/);
    if (rel.includes("icon")) {
      favicon = a.href;
      if (!rel.includes("shortcut")) break; // préférer <link rel="icon"> (souvent en PNG)
    }
  }
  const title = meta.get("og:title") ?? meta.get("twitter:title") ?? head.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1];
  return {
    title: cleanText(title && decodeEntities(title), 500),
    description: cleanText(meta.get("og:description") ?? meta.get("twitter:description") ?? meta.get("description"), 1000),
    imageUrl: absoluteHttps(meta.get("og:image") ?? meta.get("og:image:url") ?? meta.get("twitter:image"), pageUrl),
    siteName: cleanText(meta.get("og:site_name"), 255),
    faviconUrl: absoluteHttps(favicon ?? "/favicon.ico", pageUrl),
    publishedAt: parsePublishedDate(html, meta),
  };
}

/** Date valide et passée (une date future ou absurde est ignorée) */
export function validDate(s: string | undefined | null, now = Date.now()): Date | null {
  if (!s) return null;
  const d = new Date(s.trim());
  return Number.isNaN(d.getTime()) || d.getTime() > now + 86_400_000 || d.getFullYear() < 1990 ? null : d;
}

/**
 * Date de publication d'une page : métadonnées d'article (OpenGraph), microdonnées et JSON-LD (schema.org :
 * datePublished, uploadDate des vidéos YouTube). Cherchée dans toute la page : YouTube la place loin dans le corps.
 */
export function parsePublishedDate(html: string, meta?: Map<string, string>): Date | null {
  for (const key of ["article:published_time", "og:published_time", "datepublished", "date", "dc.date", "dcterms.created"]) {
    const d = validDate(meta?.get(key));
    if (d) return d;
  }
  const itemprop = html.match(/<meta\b[^>]*itemprop=["'](?:datePublished|uploadDate)["'][^>]*>/i);
  if (itemprop) {
    const d = validDate(attributes(itemprop[0]).content);
    if (d) return d;
  }
  const json = html.match(/"(?:datePublished|uploadDate|publishDate)"\s*:\s*"([^"]+)"/);
  return validDate(json?.[1]);
}

/** Titre de la page d'un wiki Triple Performance (/wiki/Titre ou ?title=Titre), pour interroger son API */
export function tripleperformanceTitle(url: string): string | null {
  try {
    const u = new URL(url);
    if (detectLinkKind(url) !== "triple_performance") return null;
    const raw = u.searchParams.get("title") ?? (u.pathname.startsWith("/wiki/") ? u.pathname.slice(6) : null);
    return raw ? decodeURIComponent(raw).replace(/_/g, " ") : null;
  } catch {
    return null;
  }
}

/** Texte de l'événement « Publication » ajouté à l'historique d'interaction quand on ajoute un lien daté */
export function publicationText(l: { url: string; kind: LinkKind; title: string | null; siteName: string | null }): string {
  const title = l.title ? ` : « ${l.title} »` : ` : ${l.url}`;
  if (l.kind === "triple_performance") return `Page Triple Performance créée${title}`;
  if (l.kind === "video") return `Vidéo publiée${l.siteName ? ` sur ${l.siteName}` : ""}${title}`;
  return `Page publiée sur ${l.siteName || displayDomain(l.url)}${title}`;
}

/** Adresse IP interne (boucle locale, réseau privé, lien local…) : interdite pour éviter de sonder le réseau interne */
export function isPrivateAddress(ip: string): boolean {
  const v4 = ip.replace(/^::ffff:/i, "");
  const p = v4.split(".").map(Number);
  if (p.length === 4 && p.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    const [a, b] = p as [number, number, number, number];
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  const v6 = ip.toLowerCase();
  return v6 === "::" || v6 === "::1" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe8") || v6.startsWith("fe9") || v6.startsWith("fea") || v6.startsWith("feb");
}

/** Délai avant de retenter la lecture d'un aperçu qui a échoué */
const RETRY_AFTER_MS = 24 * 3600_000;

/** Le lien doit-il être (re)lu ? Jamais lu, ou lu sans succès il y a plus d'un jour */
export function needsPreview(l: { title: string | null; previewFetchedAt: Date | null }, now = Date.now()): boolean {
  if (!l.previewFetchedAt) return true;
  return !l.title && now - l.previewFetchedAt.getTime() > RETRY_AFTER_MS;
}
