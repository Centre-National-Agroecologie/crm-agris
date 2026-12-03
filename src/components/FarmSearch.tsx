import { useCallback, useEffect, useRef, useState } from "react";
import FarmMap from "./FarmMap";

type FarmItem = {
  id: number;
  name: string;
  city: string | null;
  department: string | null;
  lat: number | null;
  lng: number | null;
  status: string;
  reviewNote: string | null;
  contacts: string[];
  ateliers: string[];
};
type TagFacet = { id: number; name: string; count: number };
type Facets = { tags: Record<string, TagFacet[]>; departments: { department: string | null; count: number }[] };

const CATEGORY_LABELS: Record<string, string> = {
  atelier: "Ateliers",
  culture: "Cultures",
  levier: "Leviers",
  materiel: "Matériel",
  elevage: "Élevages",
  sol: "Sols",
};

function toQuery(f: { q: string; tagIds: number[]; departments: string[] }, offset = 0) {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  f.tagIds.forEach((t) => p.append("tagIds", String(t)));
  f.departments.forEach((d) => p.append("departments", d));
  if (offset) p.set("offset", String(offset));
  return p;
}

export default function FarmSearch() {
  const [filters, setFilters] = useState({ q: "", tagIds: [] as number[], departments: [] as string[] });
  const [items, setItems] = useState<FarmItem[]>([]);
  const [total, setTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(0);
  const [facets, setFacets] = useState<Facets | null>(null);
  const [view, setView] = useState<"list" | "map">("list");
  const [loading, setLoading] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);

  const loadPage = useCallback(
    async (offset: number, replace: boolean) => {
      setLoading(true);
      const res = await fetch(`/api/farms?${toQuery(filters, offset)}`);
      const data = await res.json();
      setItems((prev) => (replace ? data.items : [...prev, ...data.items]));
      setTotal(data.total);
      setNextOffset(data.nextOffset);
      setLoading(false);
    },
    [filters],
  );

  // Nouveaux critères : on recharge la liste et les facettes (avec un léger délai pour la saisie)
  useEffect(() => {
    const t = setTimeout(() => {
      loadPage(0, true);
      fetch(`/api/farms/facets?${toQuery(filters)}`).then((r) => r.json()).then(setFacets);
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

  const toggle = <K extends "tagIds" | "departments">(key: K, value: (typeof filters)[K][number]) =>
    setFilters((f) => {
      const list = f[key] as (typeof value)[];
      return { ...f, [key]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value] };
    });

  return (
    <div style={{ display: "grid", gridTemplateColumns: "280px 1fr", gap: "1.5rem" }}>
      <aside>
        <input type="search" placeholder="Ferme, agriculteur, commune…" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
        {facets &&
          Object.entries(facets.tags).map(([cat, list]) =>
            list.length ? (
              <section key={cat}>
                <h4>{CATEGORY_LABELS[cat] ?? cat}</h4>
                {list.slice(0, 30).map((t) => (
                  <span key={t.id} className={`tag ${filters.tagIds.includes(t.id) ? "active" : ""}`} onClick={() => toggle("tagIds", t.id)}>
                    {t.name} <span className="count">{t.count}</span>
                  </span>
                ))}
              </section>
            ) : null,
          )}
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
          <strong style={{ flex: 1 }}>{total} ferme{total > 1 ? "s" : ""}</strong>
          <button className={view === "list" ? "" : "secondary"} onClick={() => setView("list")}>Liste</button>
          <button className={view === "map" ? "" : "secondary"} onClick={() => setView("map")}>Carte</button>
          <a className="button secondary" href={`/api/farms/export?${toQuery(filters)}`}>Export Excel</a>
        </div>

        {view === "map" ? (
          <FarmMap farms={items} />
        ) : (
          <table>
            <thead>
              <tr><th>Ferme</th><th>Contact</th><th>Dépt</th><th>Ateliers</th></tr>
            </thead>
            <tbody>
              {items.map((f) => (
                <tr key={f.id}>
                  <td><a href={`/fermes/${f.id}`}>{f.name}</a>{f.status !== "active" && <span className="badge-danger"> · ne plus solliciter</span>}{f.reviewNote && <span className="badge-review" title={f.reviewNote}> · à vérifier</span>}</td>
                  <td>{f.contacts.join(", ")}</td>
                  <td>{f.department}</td>
                  <td>{f.ateliers.map((a) => <span key={a} className="tag">{a}</span>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {/* NB : la carte n'affiche que les fermes déjà chargées ; à terme, un endpoint dédié renverra tous les points */}
        <div ref={sentinel} style={{ height: 1 }} />
        {loading && <p className="muted">Chargement…</p>}
      </section>
    </div>
  );
}
