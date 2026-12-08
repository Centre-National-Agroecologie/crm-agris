import { describe, expect, test } from "bun:test";
import { cleanText, decodeEntities, dedupeVideoLinks, detectLinkKind, displayDomain, googleWorkspacePreview, videoKey, isPrivateAddress, needsPreview, parseLinkPreview, parsePublishedDate, publicationText, tripleperformanceTitle } from "../src/lib/link-rules";

describe("liens des fermes", () => {
  test("type déduit de l'URL", () => {
    expect(detectLinkKind("https://wiki.tripleperformance.fr/wiki/Haies")).toBe("triple_performance");
    expect(detectLinkKind("https://www.youtube.com/watch?v=abc")).toBe("video");
    expect(detectLinkKind("https://youtu.be/abc")).toBe("video");
    expect(detectLinkKind("https://vimeo.com/123")).toBe("video");
    expect(detectLinkKind("https://www.ferme-exemple.fr")).toBe("other");
    expect(detectLinkKind("pas une url")).toBe("other");
    expect(displayDomain("https://www.youtube.com/watch?v=abc")).toBe("youtube.com");
  });

  test("identifiant de vidéo, quelle que soit la forme de l'URL", () => {
    const k = "youtube:hO__FLW7qXo";
    expect(videoKey("https://www.youtube.com/watch?v=hO__FLW7qXo")).toBe(k);
    expect(videoKey("https://youtu.be/hO__FLW7qXo?t=12")).toBe(k);
    expect(videoKey("https://m.youtube.com/watch?v=hO__FLW7qXo&feature=share")).toBe(k);
    expect(videoKey("https://www.youtube.com/embed/hO__FLW7qXo")).toBe(k);
    expect(videoKey("https://www.youtube.com/shorts/hO__FLW7qXo")).toBe(k);
    expect(videoKey("//www.youtube.com/watch?v=hO__FLW7qXo")).toBe(k);
    expect(videoKey("https://vimeo.com/123456789")).toBe("vimeo:123456789");
    expect(videoKey("https://www.youtube.com/@chaine")).toBeNull();
    expect(videoKey("https://wiki.tripleperformance.fr/wiki/Page")).toBeNull();
    expect(videoKey(null)).toBeNull();
  });

  test("vidéo déjà présentée par une page Triple Performance : seule la page est gardée", () => {
    const yt = { url: "https://youtu.be/hO__FLW7qXo", kind: "video" as const };
    const page = { url: "https://wiki.tripleperformance.fr/wiki/Semis_direct", kind: "triple_performance" as const, videoUrl: "https://www.youtube.com/watch?v=hO__FLW7qXo" };
    const other = { url: "https://www.youtube.com/watch?v=autre", kind: "video" as const };
    // Vidéo ajoutée alors que la page est déjà sur la fiche
    expect(dedupeVideoLinks([yt, other], [{ id: 1, ...page }])).toEqual({ links: [other], skipped: [yt], removeIds: [] });
    // Page ajoutée alors que la vidéo est déjà sur la fiche
    expect(dedupeVideoLinks([page], [{ id: 2, ...yt }, { id: 3, ...other }])).toEqual({ links: [page], skipped: [], removeIds: [2] });
    // Les deux ajoutés ensemble
    expect(dedupeVideoLinks([yt, page], []).links).toEqual([page]);
    // Page sans vidéo : rien n'est retiré
    expect(dedupeVideoLinks([yt], [{ id: 1, ...page, videoUrl: null }]).links).toEqual([yt]);
  });

  test("liens Google Drive : aperçu déduit de l'URL (pages privées)", () => {
    expect(googleWorkspacePreview("https://drive.google.com/drive/folders/1AbC?usp=sharing")?.title).toBe("Dossier Google Drive");
    expect(googleWorkspacePreview("https://drive.google.com/file/d/1AbC/view")?.title).toBe("Fichier Google Drive");
    expect(googleWorkspacePreview("https://docs.google.com/document/d/1AbC/edit")).toMatchObject({ title: "Document Google Docs", siteName: "Google Docs" });
    expect(googleWorkspacePreview("https://docs.google.com/spreadsheets/d/1AbC/edit#gid=0")?.title).toBe("Tableur Google Sheets");
    expect(googleWorkspacePreview("https://docs.google.com/presentation/d/1AbC/edit")?.title).toBe("Présentation Google Slides");
    expect(googleWorkspacePreview("https://www.google.com/search?q=drive")).toBeNull();
    expect(googleWorkspacePreview("https://wiki.tripleperformance.fr/wiki/Haies")).toBeNull();
  });

  test("aperçu OpenGraph, avec repli sur <title> et meta description", () => {
    const html = `<html><head><title>Titre &amp; page</title>
      <meta name="description" content="Description &quot;simple&quot;">
      <meta property="og:image" content="/images/a.jpg"><meta property="og:image" content="/images/b.jpg">
      <link rel="shortcut icon" href="/favicon.ico"><link rel="icon" href="/icon.png">
      </head><body></body></html>`;
    expect(parseLinkPreview(html, "https://wiki.exemple.fr/wiki/Page")).toEqual({
      title: "Titre & page",
      description: 'Description "simple"',
      imageUrl: "https://wiki.exemple.fr/images/a.jpg",
      siteName: null,
      faviconUrl: "https://wiki.exemple.fr/icon.png",
      publishedAt: null,
    });
    const og = `<meta property="og:title" content="Titre OG"><meta content="Desc OG" property="og:description"><meta property="og:site_name" content="Site"><title>Autre</title>`;
    const p = parseLinkPreview(og, "https://site.fr/x");
    expect([p.title, p.description, p.siteName, p.faviconUrl]).toEqual(["Titre OG", "Desc OG", "Site", "https://site.fr/favicon.ico"]);
  });

  test("illustration en http ignorée (contenu mixte)", () => {
    expect(parseLinkPreview(`<meta property="og:image" content="http://site.fr/a.jpg">`, "http://site.fr/").imageUrl).toBeNull();
  });

  test("entités HTML", () => {
    expect(decodeEntities("L&#39;eau &#x26; l&apos;air")).toBe("L'eau & l'air");
  });

  test("adresses internes refusées", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.5", "192.168.1.1", "169.254.169.254", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) expect(isPrivateAddress(ip)).toBe(true);
    for (const ip of ["93.184.216.34", "172.32.0.1", "2a00:1450:4007::1"]) expect(isPrivateAddress(ip)).toBe(false);
  });

  test("cache : relire seulement les liens jamais lus, ou en échec depuis plus d'un jour", () => {
    const now = Date.parse("2026-12-04T12:00:00Z");
    expect(needsPreview({ title: null, previewFetchedAt: null }, now)).toBe(true);
    expect(needsPreview({ title: "Ok", previewFetchedAt: new Date("2026-01-01") }, now)).toBe(false);
    expect(needsPreview({ title: null, previewFetchedAt: new Date("2026-12-04T08:00:00Z") }, now)).toBe(false);
    expect(needsPreview({ title: null, previewFetchedAt: new Date("2026-12-02T08:00:00Z") }, now)).toBe(true);
  });
});

test("aperçus : entités encodées deux fois (LinkedIn) et entités nommées", () => {
  const html = `<meta property="og:description" content="agriculteur dans l&amp;#39;Yonne &amp;mdash; BILLECO&amp;hellip;">`;
  expect(parseLinkPreview(html, "https://fr.linkedin.com/in/x").description).toBe("agriculteur dans l'Yonne — BILLECO…");
  expect(cleanText("É&Eacute;l&eacute;vage&nbsp;bio", 100)).toBe("ÉÉlévage bio");
  expect(decodeEntities("&inconnue;")).toBe("&inconnue;");
});

describe("date de création des pages liées", () => {
  test("métadonnées d'article, microdonnées YouTube, JSON-LD", () => {
    expect(parseLinkPreview(`<meta property="article:published_time" content="2022-05-10T08:00:00+02:00">`, "https://site.fr").publishedAt?.toISOString()).toBe("2022-05-10T06:00:00.000Z");
    const yt = `<html><head></head><body>${"x".repeat(400_000)}<meta itemprop="datePublished" content="2023-09-03T11:00:30-07:00"></body></html>`;
    expect(parsePublishedDate(yt)?.toISOString()).toBe("2023-09-03T18:00:30.000Z");
    expect(parsePublishedDate(`<script type="application/ld+json">{"@type":"Article","datePublished": "2021-01-15"}</script>`)?.toISOString()).toBe("2021-01-15T00:00:00.000Z");
  });

  test("date absente, invalide ou future ignorée", () => {
    expect(parsePublishedDate("<html></html>")).toBeNull();
    expect(parsePublishedDate(`{"datePublished":"bientôt"}`)).toBeNull();
    expect(parsePublishedDate(`{"datePublished":"2999-01-01"}`)).toBeNull();
  });

  test("titre d'une page Triple Performance", () => {
    expect(tripleperformanceTitle("https://wiki.tripleperformance.fr/wiki/EARL_Besnard")).toBe("EARL Besnard");
    expect(tripleperformanceTitle("https://wiki.tripleperformance.fr/wiki/Mise_en_place_de_vente_directe_d%27%C5%93ufs_bio")).toBe("Mise en place de vente directe d'œufs bio");
    expect(tripleperformanceTitle("https://wiki.tripleperformance.fr/index.php?title=Haies&action=history")).toBe("Haies");
    expect(tripleperformanceTitle("https://www.youtube.com/watch?v=abc")).toBeNull();
  });

  test("texte de l'événement Publication", () => {
    expect(publicationText({ url: "https://wiki.tripleperformance.fr/wiki/X", kind: "triple_performance", title: "EARL Besnard", siteName: null })).toBe("Page Triple Performance créée : « EARL Besnard »");
    expect(publicationText({ url: "https://youtu.be/a", kind: "video", title: "Semis direct", siteName: "YouTube" })).toBe("Vidéo publiée sur YouTube : « Semis direct »");
    expect(publicationText({ url: "https://www.ferme.fr/blog", kind: "other", title: null, siteName: null })).toBe("Page publiée sur ferme.fr : https://www.ferme.fr/blog");
  });
});
