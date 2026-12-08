/** Fiche structure modifiable sur place : informations, membres (personnes), fermes rattachées, carte, historique */
import { useState } from "react";
import { countryName, isFrance } from "@/lib/countries";
import type { getStructure } from "@/lib/structures";
import FarmMap from "./FarmMap";
import { api, Autocomplete, Editable } from "./inputs";
import { AddPerson, HistoryPanel, Icon, fullName, searchJson } from "./shared";

type Structure = NonNullable<Awaited<ReturnType<typeof getStructure>>>;
type FarmOption = { id: number; name: string; city: string | null; department: string | null };

export default function StructureSheet({ initial, typeLabels }: { initial: Structure; typeLabels: Record<string, string> }) {
  const [structure, setStructure] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  const reload = async () => setStructure(await api<Structure>(`/api/structures/${structure.id}`, "GET"));
  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      await reload();
    } catch (e) {
      setError((e as Error).message);
      throw e;
    }
  }
  const patch = (body: Record<string, unknown>) => run(() => api(`/api/structures/${structure.id}`, "PATCH", body));
  const field = (name: string) => (v: string) => patch({ [name]: v });

  /** Personne existante (id) ou nouvelle : créée d'abord (ou retrouvée si elle existe déjà), puis rattachée */
  const addPerson = (p: Record<string, unknown>) =>
    run(async () => {
      const id =
        typeof p.id === "number"
          ? p.id
          : (await api<{ id: number }>("/api/persons", "POST", Object.fromEntries(Object.entries(p).filter(([, v]) => typeof v !== "string" || v.trim() !== "")))).id;
      await api(`/api/structures/${structure.id}`, "PATCH", { addPersonIds: [id] });
    });

  const farms = structure.farms.filter(({ farm }) => !farm.mergedIntoId);

  return (
    <div className="farm-sheet">
      {error && <p className="error">{error}</p>}
      <header className="sheet-header">
        <h1>
          <Editable value={structure.name} onSave={field("name")} />
        </h1>
        <div className="sheet-meta">
        <select className="inline-select" value={structure.type} onChange={(e) => patch({ type: e.target.value })}>
          {Object.entries(typeLabels).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <span>
          <Icon name="pin" /> <Editable value={structure.city} placeholder="Commune" onSave={field("city")} />{" "}
          {isFrance(structure.country) ? (
            <>
              (<Editable value={structure.department} placeholder="dépt" onSave={field("department")} />)
            </>
          ) : (
            <>
              (<Editable value={structure.region} placeholder="région" onSave={field("region")} />)
            </>
          )}
          {" · "}
          <Editable value={countryName(structure.country)} placeholder="France" onSave={field("country")} />
        </span>
        <span>
          <Editable value={structure.website} placeholder="Site web" onSave={field("website")} />
          {structure.website && (
            <>
              {" "}
              <a href={structure.website} target="_blank" rel="noopener">
                Ouvrir le site
              </a>
            </>
          )}
        </span>
        </div>
        <div className="sheet-description">
          <Editable value={structure.description} multiline placeholder="Ajouter une mini description…" onSave={field("description")} />
        </div>
      </header>

      <div className="sheet-grid">
        <div className="sheet-main">
          <section className="card">
            <h3>Personnes ({structure.persons.length})</h3>
            <table className="compact">
              <tbody>
                {structure.persons.map(({ person: p }) => (
                  <tr key={p.id}>
                    <td>
                      <a href={`/personnes/${p.id}`}>{fullName(p)}</a>
                      {p.isAdvisor && <span className="muted"> · personne relais</span>}
                      {p.jobTitle && <span className="muted"> · {p.jobTitle}</span>}
                      {p.status !== "active" && <span className="badge-danger"> · ne plus solliciter</span>}
                    </td>
                    <td>{p.email}</td>
                    <td className="actions">
                      <button
                        type="button"
                        className="chip-remove"
                        title="Retirer de la structure"
                        onClick={() => confirm(`Retirer ${fullName(p)} de la structure ?`) && patch({ removePersonIds: [p.id] })}
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <AddPerson placeholder="+ Ajouter une personne (nom, email…)" onAdd={addPerson} />
          </section>

          <section className="card">
            <h3>Fermes ({farms.length})</h3>
            <ul>
              {farms.map(({ farm: f }) => (
                <li key={f.id}>
                  <a href={`/fermes/${f.id}`}>{f.name}</a>
                  {f.city && <span className="muted"> — {f.city}</span>}{" "}
                  <button type="button" className="chip-remove" title="Retirer de la structure" onClick={() => patch({ removeFarmIds: [f.id] })}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <Autocomplete<FarmOption>
              placeholder="+ Rattacher une ferme…"
              minChars={2}
              search={(q) => searchJson<{ items: FarmOption[] }>(`/api/farms?q=${encodeURIComponent(q)}&limit=15`).then((r) => r.items)}
              label={(f) => f.name + (f.city ? ` — ${f.city}` : "")}
              onPick={(f) => patch({ addFarmIds: [f.id] })}
            />
          </section>

          <HistoryPanel subjectType="structure" subjectId={structure.id} history={structure.history} run={run} />
        </div>
        <aside className="sheet-side">
          {farms.some(({ farm }) => farm.lat != null) && <FarmMap farms={farms.map(({ farm }) => farm)} height={300} />}
        </aside>
      </div>
    </div>
  );
}
