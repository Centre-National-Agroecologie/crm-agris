/**
 * Recherche multicritère des conseillers : texte, thématiques, structures, départements (du conseiller ou des fermes
 * qu'il suit), et « suit des fermes ayant… » (ateliers, cultures, leviers). Liste ou carte, création rapide.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import FarmMap from "./FarmMap";
import { api, Autocomplete, Chip } from "./inputs";
import { fmtDate, fullName, searchJson } from "./shared";

type AdvisorItem = {
  id: number;
  firstName: string | null;
  lastName: string;
  email: string | null;
  city: string | null;
  department: string | null;
  lat: number | null;
  lng: number | null;
  status: string;
  reviewNote: string | null;
  farmCount: number;
  lastInteraction: string | null;
  structures: { id: number; name: string }[];
};
type Facet = { id: number; name: string; count: number };
type Facets = { tags: (Facet & { category: string })[]; structures: Facet[]; departments: { department: string | null; count: number }[] };
type TagOption = { id: number; name: string; category: string };
type Filters = { q: string; tagIds: number[]; structureIds: number[]; departments: string[]; farmTags: TagOption[]; toReview: boolean; includeInactive: boolean };

const CATEGORY_LABELS: Record<string, string> = { atelier: "atelier", culture: "culture", levier: "levier", materiel: "matériel", elevage: "élevage", sol: "sol" };

function toQuery(f: Filters, offset = 0) {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  f.tagIds.forEach((t) => p.append("tagIds", String(t)));
  f.structureIds.forEach((s) => p.append("structureIds", String(s)));
  f.departments.forEach((d) => p.append("departments", d));
  f.farmTags.forEach((t) => p.append("farmTagIds", String(t.id)));
  if (f.toReview) p.set("toReview", "1");
  if (f.includeInactive) p.set("includeInactive", "1");
  if (offset) p.set("offset", String(offset));
  return p;
}

export default function AdvisorSearch() {
  const [filters, setFilters] = useState<Filters>({ q: "", tagIds: [], structureIds: [], departments: [], farmTags: [], toReview: false, includeInactive: false });
  const [items, setItems] = useState<AdvisorItem[]>([]);
  const [total, setTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(0);
  const [facets, setFacets] = useState<Facets | null>(null);
  const [view, setView] = useState<"list" | "map">("list");
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState<{ firstName: string; lastName: string; email: string; phone: string; structure: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  const loadPage = useCallback(
    async (offset: number, replace: boolean) => {
      setLoading(true);
      const data = await searchJson<{ items: AdvisorItem[]; total: number; nextOffset: number | null }>(`/api/advisors?${toQuery(filters, offset)}`);
      setItems((prev) => (replace ? data.items : [...prev, ...data.items]));
      setTotal(data.total);
      setNextOffset(data.nextOffset);
      setLoading(false);
    },
    [filters],
  );

  useEffect(() => {
    const t = setTimeout(() => {
      loadPage(0, true);
      searchJson<Facets>(`/api/advisors/facets?${toQuery(filters)}`).then(setFacets);
    }, 200);
    return () => clearTimeout(t);
  }, [filters, loadPage]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const obs = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting && nextOffset && !loading) loadPage(nextOffset, false);
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [nextOffset, loading, loadPage]);

  const toggle = <K extends "tagIds" | "structureIds" | "departments">(key: K, value: Filters[K][number]) =>
    setFilters((f) => {
      const list = f[key] as (typeof value)[];
      return { ...f, [key]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value] };
    });

  async function create(e: { preventDefault(): void }) {
    e.preventDefault();
    if (!creating) return;
    setError(null);
    try {
      const { structure, ...person } = creating;
      const res = await api<{ id: number }>("/api/persons", "POST", {
        ...Object.fromEntries(Object.entries(person).filter(([, v]) => v.trim() !== "")),
        isAdvisor: true,
        structures: structure.trim() ? [{ name: structure.trim() }] : [],
      });
      location.href = `/personnes/${res.id}`;
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "280px 1fr", gap: "1.5rem" }}>
      <aside>
        <input type="search" placeholder="Nom, email, structure, commune…" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />

        <section>
          <h4>Suit des fermes ayant…</h4>
          <div>
            {filters.farmTags.map((t) => (
              <Chip key={t.id} onRemove={() => setFilters({ ...filters, farmTags: filters.farmTags.filter((x) => x.id !== t.id) })}>
                {t.name}
              </Chip>
            ))}
          </div>
          <Autocomplete<TagOption>
            placeholder="atelier, culture, levier…"
            search={(q) => searchJson(`/api/tags?q=${encodeURIComponent(q)}`)}
            label={(t) => `${t.name} (${CATEGORY_LABELS[t.category] ?? t.category})`}
            onPick={(t) => setFilters((f) => (f.farmTags.some((x) => x.id === t.id) ? f : { ...f, farmTags: [...f.farmTags, t] }))}
          />
        </section>

        {facets && facets.structures.length > 0 && (
          <section>
            <h4>Structures</h4>
            {facets.structures.slice(0, 30).map((s) => (
              <span key={s.id} className={`tag ${filters.structureIds.includes(s.id) ? "active" : ""}`} onClick={() => toggle("structureIds", s.id)}>
                {s.name} <span className="count">{s.count}</span>
              </span>
            ))}
          </section>
        )}
        {facets && facets.tags.length > 0 && (
          <section>
            <h4>Thématiques</h4>
            {facets.tags.slice(0, 40).map((t) => (
              <span key={t.id} className={`tag ${filters.tagIds.includes(t.id) ? "active" : ""}`} onClick={() => toggle("tagIds", t.id)}>
                {t.name} <span className="count">{t.count}</span>
              </span>
            ))}
          </section>
        )}
        {facets && facets.departments.length > 0 && (
          <section>
            <h4>Départements</h4>
            <p className="muted" style={{ fontSize: "0.8em" }}>
              Celui du conseiller ou d'une ferme qu'il suit
            </p>
            {facets.departments.map((d) =>
              d.department ? (
                <span key={d.department} className={`tag ${filters.departments.includes(d.department) ? "active" : ""}`} onClick={() => toggle("departments", d.department!)}>
                  {d.department} <span className="count">{d.count}</span>
                </span>
              ) : null,
            )}
          </section>
        )}
        <section>
          <label>
            <input type="checkbox" checked={filters.toReview} onChange={(e) => setFilters({ ...filters, toReview: e.target.checked })} /> À vérifier seulement
          </label>
          <label>
            <input type="checkbox" checked={filters.includeInactive} onChange={(e) => setFilters({ ...filters, includeInactive: e.target.checked })} /> Inclure « ne plus solliciter »
          </label>
        </section>
      </aside>

      <section>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginBottom: "1rem" }}>
          <strong style={{ flex: 1 }}>
            {total} conseiller{total > 1 ? "s" : ""}
          </strong>
          <button className={view === "list" ? "" : "secondary"} onClick={() => setView("list")}>
            Liste
          </button>
          <button className={view === "map" ? "" : "secondary"} onClick={() => setView("map")}>
            Carte
          </button>
          <button onClick={() => setCreating(creating ? null : { firstName: "", lastName: "", email: "", phone: "", structure: "" })}>+ Nouveau conseiller</button>
        </div>

        {error && <p className="error">{error}</p>}
        {creating && (
          <form className="inline-form card" onSubmit={create}>
            <input autoFocus placeholder="Prénom" value={creating.firstName} onChange={(e) => setCreating({ ...creating, firstName: e.target.value })} />
            <input required placeholder="Nom *" value={creating.lastName} onChange={(e) => setCreating({ ...creating, lastName: e.target.value })} />
            <input type="email" placeholder="Email" value={creating.email} onChange={(e) => setCreating({ ...creating, email: e.target.value })} />
            <input type="tel" placeholder="Téléphone" value={creating.phone} onChange={(e) => setCreating({ ...creating, phone: e.target.value })} />
            <input placeholder="Structure" value={creating.structure} onChange={(e) => setCreating({ ...creating, structure: e.target.value })} />
            <button type="submit">Créer et ouvrir la fiche</button>
          </form>
        )}

        {view === "map" ? (
          <>
            <FarmMap farms={items.map((a) => ({ id: a.id, name: fullName(a), lat: a.lat, lng: a.lng, href: `/personnes/${a.id}`, color: "#1d4f91" }))} />
            <p className="muted">{items.filter((a) => a.lat == null).length} conseiller(s) sans localisation ne sont pas affichés.</p>
          </>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Conseiller</th>
                <th>Structures</th>
                <th>Dépt</th>
                <th>Fermes suivies</th>
                <th>Dernière interaction</th>
              </tr>
            </thead>
            <tbody>
              {items.map((a) => (
                <tr key={a.id}>
                  <td>
                    <a href={`/personnes/${a.id}`}>{fullName(a)}</a>
                    {a.status !== "active" && <span className="badge-danger"> · ne plus solliciter</span>}
                    {a.reviewNote && (
                      <span className="badge-review" title={a.reviewNote}>
                        {" "}
                        · à vérifier
                      </span>
                    )}
                    {a.email && <div className="muted">{a.email}</div>}
                  </td>
                  <td>
                    {a.structures.map((s) => (
                      <a key={s.id} className="tag" href={`/structures/${s.id}`}>
                        {s.name}
                      </a>
                    ))}
                  </td>
                  <td>{a.department}</td>
                  <td>{a.farmCount}</td>
                  <td>{fmtDate(a.lastInteraction)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div ref={sentinel} style={{ height: 1 }} />
        {loading && <p className="muted">Chargement…</p>}
      </section>
    </div>
  );
}
