/** Fiche projet modifiable : description, dates, liens, fermes et personnes participantes (avec carte), historique */
import { useState } from "react";
import type { getProject } from "@/lib/projects";
import FarmMap from "./FarmMap";
import { LinksEditor } from "./LinkCard";
import { api, Autocomplete, Editable } from "./inputs";
import { AddPerson, HistoryPanel, fullName, searchJson } from "./shared";

type Project = NonNullable<Awaited<ReturnType<typeof getProject>>>;
type FarmOption = { id: number; name: string; city: string | null };
const day = (d: string | Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : "");

export default function ProjectSheet({ initial }: { initial: Project }) {
  const [project, setProject] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      setProject(await api<Project>(`/api/projects/${project.id}`, "GET"));
    } catch (e) {
      setError((e as Error).message);
      throw e;
    }
  }
  const patch = (body: Record<string, unknown>) => run(() => api(`/api/projects/${project.id}`, "PATCH", body));
  /** Personne existante (id) ou nouvelle : créée (ou retrouvée) puis ajoutée au projet */
  const addPerson = (p: Record<string, unknown>) =>
    run(async () => {
      const id =
        typeof p.id === "number"
          ? p.id
          : (await api<{ id: number }>("/api/persons", "POST", Object.fromEntries(Object.entries(p).filter(([, v]) => typeof v !== "string" || v.trim() !== "")))).id;
      await api(`/api/projects/${project.id}`, "PATCH", { addPersonIds: [id] });
    });

  return (
    <div className="farm-sheet">
      {error && <p className="error">{error}</p>}
      <header className="sheet-header">
        <h1>
          <Editable value={project.name} onSave={(v) => patch({ name: v })} />
        </h1>
        <div className="sheet-meta">
          <span>
            Du <input type="date" className="inline-date" value={day(project.startDate)} onChange={(e) => patch({ startDate: e.target.value })} /> au{" "}
            <input type="date" className="inline-date" value={day(project.endDate)} onChange={(e) => patch({ endDate: e.target.value })} />
          </span>
        </div>
        <div className="sheet-description">
          <Editable value={project.description} multiline placeholder="Ajouter une mini description…" onSave={(v) => patch({ description: v })} />
        </div>
      </header>

      <div className="sheet-grid">
        <div className="sheet-main">
          <section className="card">
            <h3>Liens</h3>
            <LinksEditor
              links={project.links}
              withLabel
              placeholder="Coller un lien (page Triple Performance, dossier ou document Google Drive…)"
              onAdd={(url, label) => patch({ addLinks: [{ url, ...(label ? { label } : {}) }] })}
              onRemove={(id) => patch({ removeLinkIds: [id] })}
            />
          </section>

          <section className="card">
            <h3>
              Fermes ({project.farms.length}){" "}
              {project.farms.length > 0 && (
                <a className="muted" style={{ fontSize: "0.8em" }} href={`/fermes?projectIds=${project.id}`}>
                  voir dans la recherche (filtres, export Excel)
                </a>
              )}
            </h3>
            <ul>
              {project.farms.map(({ farm: f, note }) => (
                <li key={f.id}>
                  <a href={`/fermes/${f.id}`}>{f.name}</a>
                  {f.city && <span className="muted"> — {f.city}</span>}
                  {note && <span className="muted"> · {note}</span>}
                  {f.status !== "active" && <span className="badge-danger"> · ne plus solliciter</span>}{" "}
                  <button type="button" className="chip-remove" title="Retirer du projet" onClick={() => patch({ removeFarmIds: [f.id] })}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <Autocomplete<FarmOption>
              placeholder="+ Ajouter une ferme…"
              minChars={2}
              search={(q) => searchJson<{ items: FarmOption[] }>(`/api/farms?q=${encodeURIComponent(q)}&limit=15`).then((r) => r.items)}
              label={(f) => f.name + (f.city ? ` — ${f.city}` : "")}
              onPick={(f) => patch({ addFarmIds: [f.id] })}
            />
          </section>

          <section className="card">
            <h3>Personnes ({project.persons.length})</h3>
            <ul>
              {project.persons.map(({ person: p, note }) => (
                <li key={p.id}>
                  <a href={`/personnes/${p.id}`}>{fullName(p)}</a>
                  {p.isAdvisor && <span className="muted"> · personne relais</span>}
                  {note && <span className="muted"> · {note}</span>}
                  {p.status !== "active" && <span className="badge-danger"> · ne plus solliciter</span>}{" "}
                  <button type="button" className="chip-remove" title="Retirer du projet" onClick={() => patch({ removePersonIds: [p.id] })}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <AddPerson placeholder="+ Ajouter une personne (nom, email…)" onAdd={addPerson} />
          </section>

          <HistoryPanel subjectType="project" subjectId={project.id} history={project.history} run={run} />
        </div>
        <aside className="sheet-side">
          {project.farms.some(({ farm }) => farm.lat != null) && <FarmMap farms={project.farms.map(({ farm }) => farm)} height={300} />}
        </aside>
      </div>
    </div>
  );
}
