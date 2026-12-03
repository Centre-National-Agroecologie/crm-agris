/**
 * Recherche des fermes : facettes à gauche, liste (scroll infini) et carte permanente de TOUS les résultats.
 * Les filtres sont repris dans l'URL (lien partageable, retour arrière, ex. /fermes?projectIds=3).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import FarmMap from "./FarmMap";

type FarmItem = {
  id: number;
  name: string;
  city: string | null;
  department: string | null;
  status: string;
  reviewNote: string | null;
  contacts: string[];
  ateliers: string[];
};
type Point = { id: number; name: string; lat: number; lng: number; status: string };
type Facet = { id: number; name: string; count: number };
type Facets = { tags: Record<string, Facet[]>; departments: { department: string | null; count: number }[]; projects: Facet[] };
type Filters = { q: string; tagIds: number[]; departments: string[]; projectIds: number[] };

const CATEGORY_LABELS: Record<string, string> = {
  atelier: "Ateliers",
  culture: "Cultures",
  levier: "Leviers",
  materiel: "Matériel",
  elevage: "Élevages",
  sol: "Sols",
};

function toQuery(f: Filters, offset = 0) {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  f.tagIds.forEach((t) => p.append("tagIds", String(t)));
  f.departments.forEach((d) => p.append("departments", d));
  f.projectIds.forEach((id) => p.append("projectIds", String(id)));
  if (offset) p.set("offset", String(offset));
  return p;
}

/** Filtres initiaux à partir des paramètres d'URL (lus côté serveur par la page, pour un rendu identique à l'hydratation) */
export function filtersFromParams(p: URLSearchParams): Filters {
  const ints = (k: string) => p.getAll(k).map(Number).filter(Number.isInteger);
  return { q: p.get("q") ?? "", tagIds: ints("tagIds"), departments: p.getAll("departments"), projectIds: ints("projectIds") };
}

export default function FarmSearch({ initial }: { initial: Filters }) {
  const [filters, setFilters] = useState<Filters>(initial);
  const [items, setItems] = useState<FarmItem[]>([]);
  const [points, setPoints] = useState<Point[]>([]);
  const [total, setTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(0);
  const [facets, setFacets] = useState<Facets | null>(null);
  const [loading, setLoading] = useState(false);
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
      fetch(`/api/farms/points?${query}`).then((r) => r.json()).then(setPoints);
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

  const toggle = <K extends "tagIds" | "departments" | "projectIds">(key: K, value: Filters[K][number]) =>
    setFilters((f) => {
      const list = f[key] as (typeof value)[];
      return { ...f, [key]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value] };
    });

  const facetList = (title: string, list: Facet[], key: "tagIds" | "projectIds", max = 30) =>
    list.length ? (
      <section key={title}>
        <h4>{title}</h4>
        {list.slice(0, max).map((t) => (
          <span key={t.id} className={`tag ${filters[key].includes(t.id) ? "active" : ""}`} onClick={() => toggle(key, t.id)}>
            {t.name} <span className="count">{t.count}</span>
          </span>
        ))}
      </section>
    ) : null;

  return (
    <div className="search-layout">
      <aside>
        <input type="search" placeholder="Ferme, agriculteur, commune…" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
        {facets && Object.entries(facets.tags).map(([cat, list]) => facetList(CATEGORY_LABELS[cat] ?? cat, list, "tagIds"))}
        {facets && facetList("Projets", facets.projects, "projectIds", 50)}
        {facets && facets.departments.length > 0 && (
          <section>
            <h4>Départements</h4>
            {facets.departments.map((d) =>
              d.department ? (
                <span key={d.department} className={`tag ${filters.departments.includes(d.department) ? "active" : ""}`} onClick={() => toggle("departments", d.department!)}>
                  {d.department} <span className="count">{d.count}</span>
                </span>
              ) : null,
            )}
          </section>
        )}
      </aside>

      <section>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginBottom: "1rem" }}>
          <strong style={{ flex: 1 }}>
            {total} ferme{total > 1 ? "s" : ""}
          </strong>
          <a className="button secondary" href={`/api/farms/export?${toQuery(filters)}`}>
            Export Excel
          </a>
        </div>
        <table>
          <thead>
            <tr>
              <th>Ferme</th>
              <th>Contact</th>
              <th>Dépt</th>
              <th>Ateliers</th>
            </tr>
          </thead>
          <tbody>
            {items.map((f) => (
              <tr key={f.id}>
                <td>
                  <a href={`/fermes/${f.id}`}>{f.name}</a>
                  {f.status !== "active" && <span className="badge-danger"> · ne plus solliciter</span>}
                  {f.reviewNote && (
                    <span className="badge-review" title={f.reviewNote}>
                      {" "}
                      · à vérifier
                    </span>
                  )}
                </td>
                <td>{f.contacts.join(", ")}</td>
                <td>{f.department}</td>
                <td>
                  {f.ateliers.map((a) => (
                    <span key={a} className="tag">
                      {a}
                    </span>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div ref={sentinel} style={{ height: 1 }} />
        {loading && <p className="muted">Chargement…</p>}
      </section>

      <div className="search-map">
        <FarmMap farms={points.map((p) => ({ ...p, color: p.status === "active" ? undefined : "#a3271f" }))} height={560} />
        <p className="muted">
          {points.length} ferme{points.length > 1 ? "s" : ""} sur la carte
          {total > points.length && ` · ${total - points.length} sans localisation`}
        </p>
      </div>
    </div>
  );
}
