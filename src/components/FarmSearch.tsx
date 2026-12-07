/**
 * Recherche des fermes : facettes à gauche, liste (scroll infini) et carte permanente de TOUS les résultats.
 * Les filtres sont repris dans l'URL (lien partageable, retour arrière, ex. /fermes?projectIds=3).
 */
import { countryName, placeLabel } from "@/lib/countries";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatBBox, parseBBox, type BBox } from "@/lib/bbox";
import { FacetList } from "./Facets";
import { precisionWarning, type GeoPrecision } from "@/lib/geo-rules";
import FarmMap from "./FarmMap";
import { ActiveFilters, Icon, SearchBox, SearchHeader, useLabels, type ActiveFilter } from "./shared";

type FarmItem = {
  id: number;
  name: string;
  city: string | null;
  department: string | null;
  country: string;
  region: string | null;
  description: string | null;
  geoPrecision: GeoPrecision | null;
  status: string;
  reviewNote: string | null;
  contacts: string[];
  tags: { id: number; name: string; category: string }[];
  /** Raison de la correspondance quand elle n'est pas visible (particularités, historique) */
  match: { source: string; text: string } | null;
};
type Point = { id: number; name: string; lat: number; lng: number; status: string };
type Facet = { id: number; name: string; count: number };
type Facets = { tags: Record<string, Facet[]>; departments: { department: string | null; count: number }[]; countries: { country: string; count: number }[]; projects: Facet[] };
type Filters = { q: string; tagIds: number[]; departments: string[]; countries: string[]; projectIds: number[]; bbox: BBox | null };

const CATEGORY_LABELS: Record<string, string> = {
  atelier: "Ateliers",
  culture: "Cultures",
  levier: "Leviers",
  elevage: "Élevages",
  sol: "Sols",
  label: "Labels",
};

/** Ordre d'affichage des tags sur les cartes de résultats : l'atelier d'abord */
const TAG_ORDER = ["atelier", "label", "elevage", "culture", "levier", "sol"];
const MAX_TAGS = 8;

/** Carte de résultat : toute la carte mène à la fiche ; un clic sur un tag l'ajoute aux filtres */
function FarmCard({ farm: f, onTag, onHover, activeTagIds }: { farm: FarmItem; onTag: (id: number) => void; onHover: (id: number | null) => void; activeTagIds: number[] }) {
  const tags = [...f.tags].sort((a, b) => TAG_ORDER.indexOf(a.category) - TAG_ORDER.indexOf(b.category));
  const place = placeLabel(f);
  return (
    <article className={`result-card${f.status !== "active" ? " inactive" : ""}`} onMouseEnter={() => onHover(f.id)} onMouseLeave={() => onHover(null)}>
      <header>
        <a className="result-title" href={`/fermes/${f.id}`}>
          {f.name}
        </a>
        {f.status !== "active" && <span className="pill danger">ne plus solliciter</span>}
        {f.reviewNote && (
          <span className="pill review" title={f.reviewNote}>
            à vérifier
          </span>
        )}
      </header>
      <div className="result-meta">
        <span title={precisionWarning(f.geoPrecision) ?? undefined}>
          <Icon name="pin" />
          {place || <span className="muted">localisation inconnue</span>}
          {place && f.geoPrecision && f.geoPrecision !== "adresse" && <span className="muted"> · approx.</span>}
        </span>
        {f.contacts.length > 0 && (
          <span>
            <Icon name="user" />
            {f.contacts.join(", ")}
          </span>
        )}
      </div>
      {f.description && <p className="result-desc">{f.description}</p>}
      {f.match && (
        <p className="result-match">
          <span className="muted">{f.match.source} :</span> {f.match.text}
        </p>
      )}
      {tags.length > 0 && (
        <div className="result-tags">
          {tags.slice(0, MAX_TAGS).map((t) => (
            <button
              type="button"
              key={t.id}
              className={`chip ${t.category === "atelier" ? "primary" : ""} ${activeTagIds.includes(t.id) ? "active" : ""}`}
              title={activeTagIds.includes(t.id) ? "Retirer ce filtre" : "Filtrer sur ce critère"}
              onClick={() => onTag(t.id)}
            >
              {t.name}
            </button>
          ))}
          {tags.length > MAX_TAGS && <span className="muted chip-more">+{tags.length - MAX_TAGS}</span>}
        </div>
      )}
    </article>
  );
}

function toQuery(f: Filters, offset = 0) {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  f.tagIds.forEach((t) => p.append("tagIds", String(t)));
  f.departments.forEach((d) => p.append("departments", d));
  f.countries.forEach((c) => p.append("countries", c));
  f.projectIds.forEach((id) => p.append("projectIds", String(id)));
  if (f.bbox) p.set("bbox", formatBBox(f.bbox));
  if (offset) p.set("offset", String(offset));
  return p;
}

/** Filtres initiaux à partir des paramètres d'URL (lus côté serveur par la page, pour un rendu identique à l'hydratation) */
export function filtersFromParams(p: URLSearchParams): Filters {
  const ints = (k: string) => p.getAll(k).map(Number).filter(Number.isInteger);
  return { q: p.get("q") ?? "", tagIds: ints("tagIds"), departments: p.getAll("departments"), countries: p.getAll("countries"), projectIds: ints("projectIds"), bbox: parseBBox(p.get("bbox") ?? "") };
}

export default function FarmSearch({ initial }: { initial: Filters }) {
  const [filters, setFilters] = useState<Filters>(initial);
  const [items, setItems] = useState<FarmItem[]>([]);
  const [points, setPoints] = useState<Point[]>([]);
  const [total, setTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(0);
  const [facets, setFacets] = useState<Facets | null>(null);
  const [loading, setLoading] = useState(false);
  const [hovered, setHovered] = useState<number | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  const loadPage = useCallback(
    async (offset: number, replace: boolean) => {
      setLoading(true);
      const data = await fetch(`/api/farms?${toQuery(filters, offset)}`).then((r) => r.json());
      setItems((prev) => (replace ? data.items : [...prev, ...data.items]));
      setTotal(data.total);
      setNextOffset(data.nextOffset);
      setLoading(false);
    },
    [filters],
  );

  // Nouveaux critères : liste, facettes et points de la carte (avec un léger délai pour la saisie), URL mise à jour
  useEffect(() => {
    const t = setTimeout(() => {
      const query = toQuery(filters);
      history.replaceState(null, "", `${location.pathname}${query.size ? `?${query}` : ""}`);
      loadPage(0, true);
      fetch(`/api/farms/facets?${query}`).then((r) => r.json()).then(setFacets);
      // La carte montre tous les résultats hors critère de zone : on voit ce qu'il y a autour en dézoomant
      fetch(`/api/farms/points?${toQuery({ ...filters, bbox: null })}`).then((r) => r.json()).then(setPoints);
    }, 200);
    return () => clearTimeout(t);
  }, [filters, loadPage]);

  // Scroll infini
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const obs = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting && nextOffset && !loading) loadPage(nextOffset, false);
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [nextOffset, loading, loadPage]);

  const toggle = <K extends "tagIds" | "departments" | "countries" | "projectIds">(key: K, value: Filters[K][number]) =>
    setFilters((f) => {
      const list = f[key] as (typeof value)[];
      return { ...f, [key]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value] };
    });

  // Badges des critères actifs (libellés mémorisés : un tag coché peut disparaître des facettes)
  const tagLabels = useLabels<number>();
  const projectLabels = useLabels<number>();
  Object.values(facets?.tags ?? {}).flat().forEach((t) => tagLabels.remember(t.id, t.name));
  items.forEach((f) => f.tags.forEach((t) => tagLabels.remember(t.id, t.name)));
  facets?.projects.forEach((p) => projectLabels.remember(p.id, p.name));
  const active: ActiveFilter[] = [
    ...filters.tagIds.map((id) => ({ key: `t${id}`, label: tagLabels.get(id, `Critère n° ${id}`), onRemove: () => toggle("tagIds", id) })),
    ...filters.projectIds.map((id) => ({ key: `p${id}`, label: `Projet ${projectLabels.get(id, `n° ${id}`)}`, onRemove: () => toggle("projectIds", id) })),
    ...filters.departments.map((d) => ({ key: `d${d}`, label: `Département ${d}`, onRemove: () => toggle("departments", d) })),
    ...filters.countries.map((c) => ({ key: `c${c}`, label: countryName(c), onRemove: () => toggle("countries", c) })),
    ...(filters.bbox ? [{ key: "bbox", label: "Zone de la carte", onRemove: () => setFilters((f) => ({ ...f, bbox: null })) }] : []),
  ];

  const facetList = (title: string, list: Facet[], key: "tagIds" | "projectIds") => (
    <FacetList key={title} title={title} values={list.map((t) => ({ key: t.id, label: t.name, count: t.count }))} selected={filters[key]} onToggle={(id) => toggle(key, id)} />
  );

  return (
    <>
      <SearchHeader title="Fermes" exportHref={`/api/farms/export?${toQuery(filters)}`} newHref="/fermes/nouvelle" newLabel="+ Nouvelle ferme" />
      <div className="search-layout">
        <aside>
          {facets && Object.entries(facets.tags).map(([cat, list]) => facetList(CATEGORY_LABELS[cat] ?? cat, list, "tagIds"))}
          {facets && facetList("Projets", facets.projects, "projectIds")}
          {facets && (
            <FacetList
              title="Départements"
              compact
              max={12}
              values={facets.departments.flatMap((d) => (d.department ? [{ key: d.department, label: d.department, count: d.count }] : []))}
              selected={filters.departments}
              onToggle={(d) => toggle("departments", d)}
            />
          )}
          {/* Pays : seulement quand la base n'est pas que française (ou qu'un pays est déjà choisi) */}
          {facets && (facets.countries.length > 1 || filters.countries.length > 0) && (
            <FacetList
              title="Pays"
              max={12}
              values={facets.countries.map((c) => ({ key: c.country, label: countryName(c.country), count: c.count }))}
              selected={filters.countries}
              onToggle={(c) => toggle("countries", c)}
            />
          )}
        </aside>

        <section>
          <SearchBox value={filters.q} onChange={(q) => setFilters({ ...filters, q })} placeholder="Rechercher une ferme, un agriculteur, une commune…" count={`${total} ferme${total > 1 ? "s" : ""}`} />
          <ActiveFilters filters={active} onClear={() => setFilters((f) => ({ ...f, tagIds: [], projectIds: [], departments: [], countries: [], bbox: null }))} />
          <div className="result-grid">
            {items.map((f) => (
              <FarmCard key={f.id} farm={f} activeTagIds={filters.tagIds} onTag={(id) => toggle("tagIds", id)} onHover={setHovered} />
            ))}
          </div>
          {!loading && items.length === 0 && (
            <p className="muted empty">
              Aucune ferme ne correspond.
              {filters.bbox && " La recherche est limitée à la zone de la carte : dézoomer ou fermer le bandeau sur la carte."}
            </p>
          )}
          <div ref={sentinel} style={{ height: 1 }} />
          {loading && <p className="muted">Chargement…</p>}
        </section>

        <div className="search-map">
          <FarmMap
            farms={points.map((p) => ({ ...p, color: p.status === "active" ? undefined : "#a3271f" }))}
            height="max(420px, calc(100vh - 12rem))"
            area={filters.bbox}
            onAreaChange={(bbox) => setFilters((f) => ({ ...f, bbox }))}
            highlight={hovered}
          />
          <p className="muted">
            {filters.bbox
              ? `${total} ferme${total > 1 ? "s" : ""} dans la zone`
              : `${points.length} ferme${points.length > 1 ? "s" : ""} sur la carte${total > points.length ? ` · ${total - points.length} sans localisation` : ""}`}
          </p>
        </div>
      </div>
    </>
  );
}
