/**
 * Fiche en mode création (ferme, conseiller, structure, projet) : la page reprend l'en-tête de la fiche, avec le nom
 * à saisir. Pendant la saisie, les fiches existantes au nom proche sont proposées (éviter les doublons).
 * Entrée crée la fiche, qui s'ouvre aussitôt : tout le reste (contacts, adresse, tags…) se saisit sur place.
 */
import { placeLabel } from "@/lib/countries";
import { useEffect, useState } from "react";
import { api } from "./inputs";
import { searchJson } from "./shared";
import type { PersonRole } from "@/lib/roles";

export type CreateKind = "farm" | "person" | "structure" | "project";

type Values = Record<string, string>;
/** Personne grâce à qui on a eu la fiche (création d'une ferme depuis la fiche d'un conseiller) */
export type Source = { id: number; lastName: string; name: string };
type Similar = { id: number; label: string; detail?: string | null; href: string };
type Config = {
  title: string;
  fields: { key: string; placeholder: string; required?: boolean }[];
  /** Recherche des fiches existantes au nom proche */
  similar: (q: string) => Promise<Similar[]>;
  create: (v: Values, source?: Source, roles?: PersonRole[]) => Promise<{ id: number; existing?: boolean }>;
  href: (id: number) => string;
  hint: string;
};

const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" ");

const CONFIGS: Record<CreateKind, Config> = {
  farm: {
    title: "Nouvelle ferme",
    fields: [{ key: "name", placeholder: "Nom de la ferme", required: true }],
    similar: (q) =>
      searchJson<{ items: { id: number; name: string; city: string | null; department: string | null; country: string; contacts: string[] }[] }>(`/api/farms?limit=6&q=${encodeURIComponent(q)}`).then((r) =>
        r.items.map((f) => ({ id: f.id, label: f.name, detail: join(placeLabel(f), f.contacts.length ? `· ${f.contacts.join(", ")}` : null), href: `/fermes/${f.id}` })),
      ),
    // Depuis la fiche d'un conseiller (?source=) : il est enregistré comme source de la fiche
    create: (v, source) => api("/api/farms", "POST", { name: v.name, ...(source ? { source: { id: source.id, lastName: source.lastName } } : {}) }),
    href: (id) => `/fermes/${id}`,
    hint: "Contacts, adresse, ateliers, cultures, liens… se saisissent ensuite directement sur la fiche.",
  },
  person: {
    title: "Nouvelle personne",
    fields: [
      { key: "firstName", placeholder: "Prénom" },
      { key: "lastName", placeholder: "Nom", required: true },
    ],
    similar: (q) =>
      searchJson<{ id: number; firstName: string | null; lastName: string; email: string | null; isAdvisor: boolean; isFarmer: boolean }[]>(`/api/persons?q=${encodeURIComponent(q)}`).then((rows) =>
        rows.slice(0, 6).map((p) => ({ id: p.id, label: join(p.firstName, p.lastName), detail: join(p.isAdvisor ? "personne relais" : null, p.isFarmer ? "agriculteur" : null, p.email), href: `/personnes/${p.id}` })),
      ),
    // Rôle coché d'après la recherche d'où l'on vient (sinon, à cocher sur la fiche)
    create: (v, _source, roles = []) =>
      api("/api/persons", "POST", { firstName: v.firstName || undefined, lastName: v.lastName, isAdvisor: roles.includes("advisor"), isFarmer: roles.includes("farmer") }),
    href: (id) => `/personnes/${id}`,
    hint: "Rôle (conseiller, agriculteur), coordonnées, structure, thématiques, localisation… se saisissent ensuite directement sur la fiche.",
  },
  structure: {
    title: "Nouvelle structure",
    fields: [{ key: "name", placeholder: "Nom de la structure", required: true }],
    similar: (q) =>
      searchJson<{ id: number; name: string; city: string | null }[]>(`/api/structures?limit=6&q=${encodeURIComponent(q)}`).then((rows) =>
        rows.map((s) => ({ id: s.id, label: s.name, detail: s.city, href: `/structures/${s.id}` })),
      ),
    create: (v) => api("/api/structures", "POST", { name: v.name }),
    href: (id) => `/structures/${id}`,
    hint: "Type, commune, site web, personnes et fermes se saisissent ensuite directement sur la fiche.",
  },
  project: {
    title: "Nouveau projet",
    fields: [{ key: "name", placeholder: "Nom du projet", required: true }],
    similar: (q) =>
      searchJson<{ id: number; name: string; farmCount: number }[]>(`/api/projects?limit=6&q=${encodeURIComponent(q)}`).then((rows) =>
        rows.map((p) => ({ id: p.id, label: p.name, detail: `${p.farmCount} ferme${p.farmCount > 1 ? "s" : ""}`, href: `/projets/${p.id}` })),
      ),
    create: (v) => api("/api/projects", "POST", { name: v.name }),
    href: (id) => `/projets/${id}`,
    hint: "Dates, description, fermes et personnes se saisissent ensuite directement sur la fiche.",
  },
};

export default function CreateSheet({ kind, source, roles }: { kind: CreateKind; source?: Source | null; roles?: PersonRole[] }) {
  const config = CONFIGS[kind];
  const [values, setValues] = useState<Values>({});
  const [similar, setSimilar] = useState<Similar[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Recherche des doublons possibles sur le nom saisi (champ obligatoire)
  const nameKey = config.fields.find((f) => f.required)!.key;
  const q = (values[nameKey] ?? "").trim();
  useEffect(() => {
    if (q.length < 3) return setSimilar([]);
    const t = setTimeout(() => config.similar(q).then(setSimilar).catch(() => setSimilar([])), 250);
    return () => clearTimeout(t);
  }, [q, config]);

  async function submit(e: { preventDefault(): void }) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await config.create(values, source ?? undefined, roles);
      location.replace(config.href(res.id));
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <div className="farm-sheet">
      <form className="sheet-header create-header" onSubmit={submit}>
        <span className="pill create-pill">
          {kind === "person" && roles?.length === 1 ? (roles[0] === "advisor" ? "Nouvelle personne relais" : "Nouvel agriculteur") : config.title}
        </span>
        <div className="create-fields">
          {config.fields.map((f, i) => (
            <input
              key={f.key}
              className="create-name"
              autoFocus={i === 0}
              required={f.required}
              placeholder={f.placeholder + (f.required ? " *" : "")}
              value={values[f.key] ?? ""}
              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
            />
          ))}
        </div>
        {source && <p className="muted">Fiche obtenue grâce à {source.name}</p>}
        <div className="create-actions">
          <button type="submit" disabled={saving}>
            {saving ? "Création…" : "Créer la fiche"}
          </button>
          <span className="muted">Entrée pour créer. {config.hint}</span>
        </div>
        {error && <p className="error">{error}</p>}
      </form>

      {similar.length > 0 && (
        <section className="card create-similar">
          <h3>Fiches existantes au nom proche</h3>
          <p className="muted">Pour éviter un doublon, ouvrir la fiche existante si c'est la même.</p>
          <ul>
            {similar.map((s) => (
              <li key={s.id}>
                <a href={s.href}>{s.label}</a>
                {s.detail && <span className="muted"> — {s.detail}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
