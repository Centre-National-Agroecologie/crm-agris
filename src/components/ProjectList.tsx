/** Liste des projets : recherche, création, nombre de fermes et de personnes */
import { useEffect, useState } from "react";
import { api } from "./inputs";
import { fmtDate, searchJson } from "./shared";

type ProjectItem = { id: number; name: string; description: string | null; startDate: string | null; endDate: string | null; farmCount: number; personCount: number };

export default function ProjectList() {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<ProjectItem[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => searchJson<ProjectItem[]>(`/api/projects?limit=500&q=${encodeURIComponent(q)}`).then(setItems), 200);
    return () => clearTimeout(t);
  }, [q]);

  async function create(e: { preventDefault(): void }) {
    e.preventDefault();
    setError(null);
    try {
      const res = await api<{ id: number }>("/api/projects", "POST", { name });
      location.href = `/projets/${res.id}`;
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <>
      <form className="inline-form card" onSubmit={create}>
        <input required placeholder="Nouveau projet *" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit">Créer</button>
      </form>
      {error && <p className="error">{error}</p>}
      <input type="search" placeholder="Rechercher un projet…" value={q} onChange={(e) => setQ(e.target.value)} style={{ margin: "0.5rem 0" }} />
      <table>
        <thead>
          <tr>
            <th>Projet</th>
            <th>Période</th>
            <th>Fermes</th>
            <th>Personnes</th>
          </tr>
        </thead>
        <tbody>
          {items.map((p) => (
            <tr key={p.id}>
              <td>
                <a href={`/projets/${p.id}`}>{p.name}</a>
                {p.description && <div className="muted">{p.description.slice(0, 140)}</div>}
              </td>
              <td>{[fmtDate(p.startDate), fmtDate(p.endDate)].filter(Boolean).join(" → ")}</td>
              <td>{p.farmCount > 0 ? <a href={`/fermes?projectIds=${p.id}`}>{p.farmCount}</a> : 0}</td>
              <td>{p.personCount}</td>
            </tr>
          ))}
          {items.length === 0 && (
            <tr>
              <td colSpan={4} className="muted">
                Aucun projet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </>
  );
}
