/**
 * Recherche de structures, sur le modèle de la recherche de fermes : critères à gauche (type, département),
 * recherche plein texte au-dessus des résultats en cartes, carte à droite (recherche par la zone affichée).
 * Création et export dans l'en-tête.
 */
import { placeLabel } from "@/lib/countries";
import type { BBox } from "@/lib/bbox";
import { useEffect, useState } from "react";
import FarmMap from "./FarmMap";
import { FacetList } from "./Facets";
import { ActiveFilters, Icon, SearchBox, SearchHeader, searchJson } from "./shared";

type StructureItem = { id: number; name: string; type: string; city: string | null; department: string | null; country: string; region: string | null; website: string | null; personCount: number; farmCount: number; lat: number | null; lng: number | null;
  /** Lieu de la première personne rattachée localisée, quand la structure n'a pas de localisation propre */
  place?: { city: string | null; department: string | null; country: string; region: string | null };
};

/** Valeurs d'un critère avec leur nombre de résultats */
function countBy<T>(items: T[], key: (t: T) => string | null) {
  const counts = new Map<string, number>();
  for (const i of items) {
    const k = key(i);
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}

export default function StructureList({ typeLabels }: { typeLabels: Record<string, string> }) {
  const [q, setQ] = useState("");
  const [types, setTypes] = useState<string[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [all, setAll] = useState<StructureItem[]>([]);
  const [bbox, setBBox] = useState<BBox | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);

  useEffect(() => {
    const t = setTimeout(() => searchJson<StructureItem[]>(`/api/structures?${new URLSearchParams({ q, limit: "500" })}`).then(setAll), 200);
    return () => clearTimeout(t);
  }, [q]);

  // Chaque critère est compté sur les résultats filtrés par les autres critères (zone de la carte comprise)
  const inArea = (s: StructureItem) => !bbox || (s.lat != null && s.lng != null && s.lat >= bbox.south && s.lat <= bbox.north && s.lng >= bbox.west && s.lng <= bbox.east);
  const byType = all.filter((s) => inArea(s) && (!departments.length || departments.includes(s.department ?? "")));
  const byDepartment = all.filter((s) => inArea(s) && (!types.length || types.includes(s.type)));
  const items = byType.filter((s) => !types.length || types.includes(s.type));
  // La carte montre tous les résultats des critères, hors zone (sinon dézoomer ne ferait rien réapparaître)
  const filtered = all.filter((s) => (!departments.length || departments.includes(s.department ?? "")) && (!types.length || types.includes(s.type)));
  const located = filtered.filter((s) => s.lat != null && s.lng != null);
  const toggle = (list: string[], set: (v: string[]) => void) => (v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const query = new URLSearchParams({ q });
  types.forEach((t) => query.append("types", t));
  departments.forEach((d) => query.append("departments", d));

  return (
    <>
      <SearchHeader title="Structures" exportHref={`/api/structures/export?${query}`} newHref="/structures/nouvelle" newLabel="+ Nouvelle structure" />
      <div className="search-layout">
        <aside>
          <FacetList title="Type" values={countBy(byType, (s) => s.type).map(([k, n]) => ({ key: k, label: typeLabels[k] ?? k, count: n }))} selected={types} onToggle={toggle(types, setTypes)} />
          <FacetList
            title="Départements"
            compact
            max={12}
            values={countBy(byDepartment, (s) => s.department).map(([k, n]) => ({ key: k, label: k, count: n }))}
            selected={departments}
            onToggle={toggle(departments, setDepartments)}
          />
        </aside>
        <section>
          <SearchBox value={q} onChange={setQ} placeholder="Rechercher une structure (nom, commune)…" count={`${items.length} structure${items.length > 1 ? "s" : ""}`} />
          <ActiveFilters
            filters={[
              ...types.map((t) => ({ key: `t${t}`, label: typeLabels[t] ?? t, onRemove: () => setTypes(types.filter((x) => x !== t)) })),
              ...departments.map((d) => ({ key: `d${d}`, label: `Département ${d}`, onRemove: () => setDepartments(departments.filter((x) => x !== d)) })),
              ...(bbox ? [{ key: "bbox", label: "Zone de la carte", onRemove: () => setBBox(null) }] : []),
            ]}
            onClear={() => {
              setTypes([]);
              setDepartments([]);
              setBBox(null);
            }}
          />
          <div className="result-grid">
            {items.map((s) => (
              <article key={s.id} className="result-card" onMouseEnter={() => setHovered(s.id)} onMouseLeave={() => setHovered(null)}>
                <header>
                  <a className="result-title" href={`/structures/${s.id}`}>
                    {s.name}
                  </a>
                </header>
                <div className="result-meta">
                  <span>
                    <Icon name="pin" />
                    {placeLabel(s.place ?? s) ? (
                      <span title={s.place ? "Lieu d'une personne de la structure" : undefined}>{placeLabel(s.place ?? s)}</span>
                    ) : (
                      <span className="muted">localisation inconnue</span>
                    )}
                  </span>
                </div>
                <div className="result-stats">
                  <span>
                    <Icon name="user" />
                    <strong>{s.personCount}</strong> personne{s.personCount > 1 ? "s" : ""}
                  </span>
                  <span>
                    <Icon name="farm" />
                    <strong>{s.farmCount}</strong> ferme{s.farmCount > 1 ? "s" : ""}
                  </span>
                </div>
                <div className="result-tags">
                  <span className="chip primary static">{typeLabels[s.type] ?? s.type}</span>
                </div>
              </article>
            ))}
          </div>
          {items.length === 0 && (
            <p className="muted empty">
              Aucune structure ne correspond.
              {bbox && " La recherche est limitée à la zone de la carte : dézoomer ou fermer le bandeau sur la carte."}
            </p>
          )}
        </section>

        <div className="search-map">
          <FarmMap
            farms={located.map((s) => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng, href: `/structures/${s.id}` }))}
            height="max(420px, calc(100vh - 12rem))"
            area={bbox}
            onAreaChange={setBBox}
            highlight={hovered}
          />
          <p className="muted">
            {bbox
              ? `${items.length} structure${items.length > 1 ? "s" : ""} dans la zone`
              : `${located.length} structure${located.length > 1 ? "s" : ""} sur la carte${filtered.length > located.length ? ` · ${filtered.length - located.length} sans localisation` : ""}`}
          </p>
        </div>
      </div>
    </>
  );
}
