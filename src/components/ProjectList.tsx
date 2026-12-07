/**
 * Recherche de projets, sur le modèle de la recherche de fermes : critère de période à gauche, recherche plein texte
 * au-dessus des résultats en cartes. Création et export dans l'en-tête.
 */
import { useEffect, useState } from "react";
import { PERIOD_LABELS, projectPeriod, projectPeriods, type ProjectPeriod } from "@/lib/period";
import { FacetList } from "./Facets";
import { ActiveFilters, fmtDate, Icon, SearchBox, SearchHeader, searchJson } from "./shared";

type ProjectItem = { id: number; name: string; description: string | null; startDate: string | null; endDate: string | null; farmCount: number; personCount: number };

export default function ProjectList() {
  const [q, setQ] = useState("");
  const [periods, setPeriods] = useState<ProjectPeriod[]>([]);
  const [all, setAll] = useState<ProjectItem[]>([]);

  useEffect(() => {
    const t = setTimeout(() => searchJson<ProjectItem[]>(`/api/projects?limit=500&q=${encodeURIComponent(q)}`).then(setAll), 200);
    return () => clearTimeout(t);
  }, [q]);

  const items = all.filter((p) => !periods.length || periods.includes(projectPeriod(p)));
  const periodValues = projectPeriods
    .map((k) => ({ key: k, label: PERIOD_LABELS[k], count: all.filter((p) => projectPeriod(p) === k).length }))
    .filter((v) => v.count > 0);

  const query = new URLSearchParams({ q });
  periods.forEach((p) => query.append("periods", p));

  return (
    <>
      <SearchHeader title="Projets" exportHref={`/api/projects/export?${query}`} newHref="/projets/nouveau" newLabel="+ Nouveau projet" />
      <div className="search-layout no-map">
        <aside>
          <FacetList title="Période" values={periodValues} selected={periods} onToggle={(k) => setPeriods(periods.includes(k) ? periods.filter((x) => x !== k) : [...periods, k])} />
        </aside>
        <section>
          <SearchBox value={q} onChange={setQ} placeholder="Rechercher un projet…" count={`${items.length} projet${items.length > 1 ? "s" : ""}`} />
          <ActiveFilters filters={periods.map((k) => ({ key: k, label: PERIOD_LABELS[k], onRemove: () => setPeriods(periods.filter((x) => x !== k)) }))} onClear={() => setPeriods([])} />
          <div className="result-grid">
            {items.map((p) => {
              const dates = [fmtDate(p.startDate), fmtDate(p.endDate)].filter(Boolean).join(" → ");
              return (
                <article key={p.id} className="result-card">
                  <header>
                    <a className="result-title" href={`/projets/${p.id}`}>
                      {p.name}
                    </a>
                    <span className="pill period">{PERIOD_LABELS[projectPeriod(p)]}</span>
                  </header>
                  <div className="result-meta">
                    <span>
                      <Icon name="clock" />
                      {dates || <span className="muted">dates non renseignées</span>}
                    </span>
                  </div>
                  {p.description && <p className="result-desc">{p.description}</p>}
                  <div className="result-stats">
                    <span>
                      <Icon name="farm" />
                      {p.farmCount > 0 ? (
                        <a className="raised" href={`/fermes?projectIds=${p.id}`} title="Voir ces fermes dans la recherche">
                          <strong>{p.farmCount}</strong> ferme{p.farmCount > 1 ? "s" : ""}
                        </a>
                      ) : (
                        <span>
                          <strong>0</strong> ferme
                        </span>
                      )}
                    </span>
                    <span>
                      <Icon name="user" />
                      <strong>{p.personCount}</strong> personne{p.personCount > 1 ? "s" : ""}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
          {items.length === 0 && <p className="muted empty">Aucun projet ne correspond.</p>}
        </section>
      </div>
    </>
  );
}
