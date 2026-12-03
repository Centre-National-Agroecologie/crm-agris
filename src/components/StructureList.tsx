/** Liste des structures : recherche, filtre par type, création rapide */
import { useEffect, useState } from "react";
import { api } from "./inputs";
import { searchJson } from "./shared";

type StructureItem = { id: number; name: string; type: string; city: string | null; department: string | null; personCount: number; farmCount: number };

export default function StructureList({ typeLabels }: { typeLabels: Record<string, string> }) {
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [items, setItems] = useState<StructureItem[]>([]);
  const [draft, setDraft] = useState({ name: "", type: "autre", city: "" });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      const p = new URLSearchParams({ q, limit: "500" });
      if (type) p.set("type", type);
      searchJson<StructureItem[]>(`/api/structures?${p}`).then(setItems);
    }, 200);
    return () => clearTimeout(t);
  }, [q, type]);

  async function create(e: { preventDefault(): void }) {
    e.preventDefault();
    setError(null);
    try {
      const res = await api<{ id: number }>("/api/structures", "POST", { ...draft, city: draft.city || undefined });
      location.href = `/structures/${res.id}`;
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <>
      <form className="inline-form card" onSubmit={create}>
        <input required placeholder="Nouvelle structure *" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        <select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
          {Object.entries(typeLabels).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <input placeholder="Commune" value={draft.city} onChange={(e) => setDraft({ ...draft, city: e.target.value })} />
        <button type="submit">Créer</button>
      </form>
      {error && <p className="error">{error}</p>}

      <div className="inline-form">
        <input type="search" placeholder="Rechercher (nom, commune)…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Tous les types</option>
          {Object.entries(typeLabels).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <table>
        <thead>
          <tr>
            <th>Structure</th>
            <th>Type</th>
            <th>Commune</th>
            <th>Personnes</th>
            <th>Fermes</th>
          </tr>
        </thead>
        <tbody>
          {items.map((s) => (
            <tr key={s.id}>
              <td>
                <a href={`/structures/${s.id}`}>{s.name}</a>
              </td>
              <td>{typeLabels[s.type] ?? s.type}</td>
              <td>
                {s.city}
                {s.department && <span className="muted"> ({s.department})</span>}
              </td>
              <td>{s.personCount}</td>
              <td>{s.farmCount}</td>
            </tr>
          ))}
          {items.length === 0 && (
            <tr>
              <td colSpan={5} className="muted">
                Aucune structure.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </>
  );
}
