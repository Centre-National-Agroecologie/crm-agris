/**
 * Recherche multicritère des personnes : rôle (conseillers, agriculteurs), texte, thématiques, structures, départements
 * (de la personne ou de ses fermes), et « fermes ayant… » (ateliers, cultures, leviers). Liste et carte.
 */
import { countryName, placeLabel } from "@/lib/countries";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatBBox, type BBox } from "@/lib/bbox";
import { FacetList } from "./Facets";
import FarmMap from "./FarmMap";
import { Autocomplete, Chip } from "./inputs";
import { formatPhone } from "@/lib/normalize";
import { ROLE_LABELS, type PersonRole } from "@/lib/roles";
import { ActiveFilters, fmtDate, fullName, Icon, SearchBox, SearchHeader, searchJson, useLabels, type ActiveFilter } from "./shared";

type PersonItem = {
  id: number;
  firstName: string | null;
  lastName: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  department: string | null;
  country: string;
  region: string | null;
  lat: number | null;
  lng: number | null;
  status: string;
  reviewNote: string | null;
  isAdvisor: boolean;
  isFarmer: boolean;
  /** Fermes suivies (conseiller) */
  farmCount: number;
  /** Fermes dont la personne est contact (agriculteur) */
  contactFarmCount: number;
  lastInteraction: string | null;
  structures: { id: number; name: string }[];
  tags: { id: number; name: string }[];
  /** Raison de la correspondance quand elle n'est pas visible (fonction, présentation, notes, historique) */
  match: { source: string; text: string } | null;
};
type Facet = { id: number; name: string; count: number };
type Facets = { roles: { key: PersonRole; label: string; count: number }[]; tags: (Facet & { category: string })[]; structures: Facet[]; departments: { department: string | null; count: number }[]; countries: { country: string; count: number }[] };
type TagOption = { id: number; name: string; category: string };
type Filters = { roles: PersonRole[]; q: string; tagIds: number[]; structureIds: number[]; departments: string[]; countries: string[]; farmTags: TagOption[]; toReview: boolean; includeInactive: boolean; bbox: BBox | null };

const CATEGORY_LABELS: Record<string, string> = { atelier: "atelier", culture: "culture", levier: "levier", elevage: "élevage", sol: "sol", label: "label" };

function toQuery(f: Filters, offset = 0) {
  const p = new URLSearchParams();
  f.roles.forEach((r) => p.append("roles", r));
  if (f.q) p.set("q", f.q);
  f.tagIds.forEach((t) => p.append("tagIds", String(t)));
  f.structureIds.forEach((s) => p.append("structureIds", String(s)));
  f.departments.forEach((d) => p.append("departments", d));
  f.countries.forEach((c) => p.append("countries", c));
  f.farmTags.forEach((t) => p.append("farmTagIds", String(t.id)));
  if (f.toReview) p.set("toReview", "1");
  if (f.includeInactive) p.set("includeInactive", "1");
  if (f.bbox) p.set("bbox", formatBBox(f.bbox));
  if (offset) p.set("offset", String(offset));
  return p;
}

/** Carte de résultat : toute la carte mène à la fiche ; un clic sur une structure ou une thématique filtre */
function PersonCard({
  person: a,
  filters,
  onToggle,
  onHover,
}: {
  person: PersonItem;
  filters: Filters;
  onToggle: (key: "structureIds" | "tagIds", id: number) => void;
  onHover: (id: number | null) => void;
}) {
  const place = placeLabel(a);
  const chip = (key: "structureIds" | "tagIds", t: { id: number; name: string }, primary = false) => (
    <button type="button" key={`${key}-${t.id}`} className={`chip ${primary ? "primary" : ""} ${filters[key].includes(t.id) ? "active" : ""}`} title="Filtrer sur ce critère" onClick={() => onToggle(key, t.id)}>
      {t.name}
    </button>
  );
  return (
    <article className={`result-card${a.status !== "active" ? " inactive" : ""}`} onMouseEnter={() => onHover(a.id)} onMouseLeave={() => onHover(null)}>
      <header>
        <a className="result-title" href={`/personnes/${a.id}`}>
          {fullName(a)}
        </a>
        {a.isAdvisor && <span className="pill role-advisor">personne relais</span>}
        {a.isFarmer && <span className="pill role-farmer">agriculteur</span>}
        {a.status !== "active" && <span className="pill danger">ne plus solliciter</span>}
        {a.reviewNote && (
          <span className="pill review" title={a.reviewNote}>
            à vérifier
          </span>
        )}
      </header>
      <div className="result-meta">
        {place && (
          <span>
            <Icon name="pin" />
            {place}
          </span>
        )}
        {a.email && (
          <a className="raised" href={`mailto:${a.email}`}>
            <Icon name="mail" />
            {a.email}
          </a>
        )}
        {a.phone && (
          <a className="raised" href={`tel:${a.phone}`}>
            <Icon name="phone" />
            {formatPhone(a.phone)}
          </a>
        )}
      </div>
      {a.match && (
        <p className="result-match">
          <span className="muted">{a.match.source} :</span> {a.match.text}
        </p>
      )}
      <div className="result-stats">
        {(a.isFarmer || a.contactFarmCount > 0) && (
          <span>
            <Icon name="farm" />
            <strong>{a.contactFarmCount}</strong> ferme{a.contactFarmCount > 1 ? "s" : ""}
          </span>
        )}
        {(a.isAdvisor || a.farmCount > 0) && (
          <span>
            <Icon name="farm" />
            <strong>{a.farmCount}</strong> ferme{a.farmCount > 1 ? "s" : ""} suivie{a.farmCount > 1 ? "s" : ""}
          </span>
        )}
        <span>
          <Icon name="clock" />
          {a.lastInteraction ? `Dernière interaction : ${fmtDate(a.lastInteraction)}` : "Aucune interaction"}
        </span>
      </div>
      {(a.structures.length > 0 || a.tags.length > 0) && (
        <div className="result-tags">
          {a.structures.map((st) => chip("structureIds", st, true))}
          {a.tags.map((t) => chip("tagIds", t))}
        </div>
      )}
    </article>
  );
}

export default function PersonSearch({ initialRoles = [] }: { initialRoles?: PersonRole[] }) {
  const [filters, setFilters] = useState<Filters>({ roles: initialRoles, q: "", tagIds: [], structureIds: [], departments: [], countries: [], farmTags: [], toReview: false, includeInactive: false, bbox: null });
  const [items, setItems] = useState<PersonItem[]>([]);
  const [total, setTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(0);
  const [facets, setFacets] = useState<Facets | null>(null);
  const [points, setPoints] = useState<{ id: number; firstName: string | null; lastName: string; lat: number; lng: number; isAdvisor: boolean }[]>([]);
  const [loading, setLoading] = useState(false);
  const [hovered, setHovered] = useState<number | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  const loadPage = useCallback(
    async (offset: number, replace: boolean) => {
      setLoading(true);
      const data = await searchJson<{ items: PersonItem[]; total: number; nextOffset: number | null }>(`/api/persons/search?${toQuery(filters, offset)}`);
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
      searchJson<Facets>(`/api/persons/search/facets?${toQuery(filters)}`).then(setFacets);
      searchJson<typeof points>(`/api/persons/search/points?${toQuery({ ...filters, bbox: null })}`).then(setPoints);
    }, 200);
    return () => clearTimeout(t);
  }, [filters, loadPage]);

  // Le rôle choisi reste dans l'URL (lien partageable, retour arrière)
  useEffect(() => {
    const url = new URL(location.href);
    url.searchParams.delete("role");
    filters.roles.forEach((r) => url.searchParams.append("role", r));
    history.replaceState(null, "", url);
  }, [filters.roles]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const obs = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting && nextOffset && !loading) loadPage(nextOffset, false);
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [nextOffset, loading, loadPage]);

  const toggle = <K extends "tagIds" | "structureIds" | "departments" | "countries">(key: K, value: Filters[K][number]) =>
    setFilters((f) => {
      const list = f[key] as (typeof value)[];
      return { ...f, [key]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value] };
    });

  // Badges des critères actifs (libellés mémorisés : une valeur cochée peut disparaître des facettes)
  const tagLabels = useLabels<number>();
  const structureLabels = useLabels<number>();
  facets?.tags.forEach((t) => tagLabels.remember(t.id, t.name));
  facets?.structures.forEach((x) => structureLabels.remember(x.id, x.name));
  items.forEach((a) => {
    a.tags.forEach((t) => tagLabels.remember(t.id, t.name));
    a.structures.forEach((x) => structureLabels.remember(x.id, x.name));
  });
  const toggleRole = (r: PersonRole) => setFilters((f) => ({ ...f, roles: f.roles.includes(r) ? f.roles.filter((x) => x !== r) : [...f.roles, r] }));
  const active: ActiveFilter[] = [
    ...filters.roles.map((r) => ({ key: `r${r}`, label: ROLE_LABELS[r], onRemove: () => toggleRole(r) })),
    ...filters.farmTags.map((t) => ({ key: `f${t.id}`, label: `Fermes : ${t.name}`, onRemove: () => setFilters((f) => ({ ...f, farmTags: f.farmTags.filter((x) => x.id !== t.id) })) })),
    ...filters.structureIds.map((id) => ({ key: `s${id}`, label: structureLabels.get(id, `Structure n° ${id}`), onRemove: () => toggle("structureIds", id) })),
    ...filters.tagIds.map((id) => ({ key: `t${id}`, label: tagLabels.get(id, `Thématique n° ${id}`), onRemove: () => toggle("tagIds", id) })),
    ...filters.departments.map((d) => ({ key: `d${d}`, label: `Département ${d}`, onRemove: () => toggle("departments", d) })),
    ...filters.countries.map((c) => ({ key: `c${c}`, label: countryName(c), onRemove: () => toggle("countries", c) })),
    ...(filters.toReview ? [{ key: "review", label: "À vérifier seulement", onRemove: () => setFilters((f) => ({ ...f, toReview: false })) }] : []),
    ...(filters.includeInactive ? [{ key: "inactive", label: "Avec « ne plus solliciter »", onRemove: () => setFilters((f) => ({ ...f, includeInactive: false })) }] : []),
    ...(filters.bbox ? [{ key: "bbox", label: "Zone de la carte", onRemove: () => setFilters((f) => ({ ...f, bbox: null })) }] : []),
  ];

  return (
    <>
      <SearchHeader
        title="Personnes"
        exportHref={`/api/persons/search/export?${toQuery(filters)}`}
        newHref={`/personnes/nouvelle${filters.roles.length === 1 ? `?role=${filters.roles[0]}` : ""}`}
        newLabel="+ Nouvelle personne"
      />
      <div className="search-layout">
        <aside>
          <FacetList title="Rôle" values={facets?.roles ?? []} selected={filters.roles} onToggle={toggleRole} />
          <section className="facet">
            <h4>Fermes ayant…</h4>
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

          {facets && (
            <>
              <FacetList title="Structures" values={facets.structures.map((x) => ({ key: x.id, label: x.name, count: x.count }))} selected={filters.structureIds} onToggle={(id) => toggle("structureIds", id)} />
              <FacetList title="Thématiques" values={facets.tags.map((t) => ({ key: t.id, label: t.name, count: t.count }))} selected={filters.tagIds} onToggle={(id) => toggle("tagIds", id)} />
              <FacetList
                title="Départements (personne ou ses fermes)"
                compact
                max={12}
                values={facets.departments.flatMap((d) => (d.department ? [{ key: d.department, label: d.department, count: d.count }] : []))}
                selected={filters.departments}
                onToggle={(d) => toggle("departments", d)}
              />
              {(facets.countries.length > 1 || filters.countries.length > 0) && (
                <FacetList
                  title="Pays"
                  max={12}
                  values={facets.countries.map((c) => ({ key: c.country, label: countryName(c.country), count: c.count }))}
                  selected={filters.countries}
                  onToggle={(c) => toggle("countries", c)}
                />
              )}
            </>
          )}
          <section className="facet facet-options">
            <label>
              <input type="checkbox" checked={filters.toReview} onChange={(e) => setFilters({ ...filters, toReview: e.target.checked })} /> À vérifier seulement
            </label>
            <label>
              <input type="checkbox" checked={filters.includeInactive} onChange={(e) => setFilters({ ...filters, includeInactive: e.target.checked })} /> Inclure « ne plus solliciter »
            </label>
          </section>
        </aside>

        <section>
          <SearchBox value={filters.q} onChange={(q) => setFilters({ ...filters, q })} placeholder="Rechercher une personne (nom, email, structure, commune, notes, historique…)" count={`${total} personne${total > 1 ? "s" : ""}`} />
          <ActiveFilters filters={active} onClear={() => setFilters((f) => ({ ...f, roles: [], tagIds: [], structureIds: [], departments: [], countries: [], farmTags: [], toReview: false, includeInactive: false, bbox: null }))} />


          <div className="result-grid">
            {items.map((a) => (
              <PersonCard key={a.id} person={a} filters={filters} onToggle={toggle} onHover={setHovered} />
            ))}
          </div>
          {!loading && items.length === 0 && (
            <p className="muted empty">
              Aucune personne ne correspond.
              {filters.bbox && " La recherche est limitée à la zone de la carte : dézoomer ou fermer le bandeau sur la carte."}
            </p>
          )}
          <div ref={sentinel} style={{ height: 1 }} />
          {loading && <p className="muted">Chargement…</p>}
        </section>

        <div className="search-map">
          <FarmMap
            farms={points.map((a) => ({ id: a.id, name: fullName(a), lat: a.lat, lng: a.lng, href: `/personnes/${a.id}`, color: a.isAdvisor ? "#1d4f91" : "#2e7d32" }))}
            height="max(420px, calc(100vh - 12rem))"
            area={filters.bbox}
            onAreaChange={(bbox) => setFilters((f) => ({ ...f, bbox }))}
            highlight={hovered}
          />
          <p className="muted">
            {filters.bbox
              ? `${total} personne${total > 1 ? "s" : ""} dans la zone`
              : `${points.length} personne${points.length > 1 ? "s" : ""} sur la carte${total > points.length ? ` · ${total - points.length} sans localisation` : ""}`}
          </p>
        </div>
      </div>
    </>
  );
}
