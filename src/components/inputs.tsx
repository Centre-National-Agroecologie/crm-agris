import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Champ modifiable sur place : on clique sur la valeur, on tape, Entrée (ou sortie du champ) enregistre,
 * Échap annule. En multiligne, Entrée va à la ligne et Ctrl+Entrée enregistre.
 */
export function Editable({
  value,
  onSave,
  placeholder = "Cliquer pour renseigner",
  multiline = false,
  type = "text",
  display,
  boxed = false,
}: {
  value: string | number | null | undefined;
  onSave: (value: string) => Promise<unknown>;
  placeholder?: string;
  multiline?: boolean;
  type?: "text" | "email" | "tel" | "number";
  /** Rendu personnalisé de la valeur hors édition */
  display?: ReactNode;
  /** Affiché comme un champ de formulaire (bordure) : pour les valeurs courtes d'un formulaire (surface, UTH…) */
  boxed?: boolean;
}) {
  const initial = value == null ? "" : String(value);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setDraft(initial), [initial]);

  async function save() {
    if (draft === initial) return setEditing(false);
    setSaving(true);
    setError(null);
    try {
      await onSave(draft);
      setEditing(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (!editing) {
    return (
      <span className={`editable${boxed ? " boxed" : ""}${multiline ? " multiline" : ""}`} tabIndex={0} onClick={() => setEditing(true)} onKeyDown={(e) => e.key === "Enter" && setEditing(true)} title="Cliquer pour modifier">
        {initial ? (display ?? initial) : <span className="muted">{placeholder}</span>}
      </span>
    );
  }
  const common = {
    autoFocus: true,
    value: draft,
    disabled: saving,
    onBlur: save,
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        setDraft(initial);
        setEditing(false);
      } else if (e.key === "Enter" && (!multiline || e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        save();
      }
    },
  };
  return (
    <span className={multiline ? "editing multiline" : "editing"}>
      {multiline ? <textarea rows={Math.min(15, Math.max(4, Math.ceil(draft.length / 70) + draft.split("\n").length))} {...common} /> : <input type={type} inputMode={type === "number" ? "decimal" : undefined} {...common} />}
      {multiline && <small className="muted">Ctrl+Entrée pour enregistrer, Échap pour annuler</small>}
      {error && <small className="error">{error}</small>}
    </span>
  );
}

/**
 * Autocomplétion avec liste déroulante (flèches + Entrée) ; si `onCreate` est fourni,
 * on peut créer une nouvelle valeur quand rien ne correspond.
 */
export function Autocomplete<T>({
  search,
  label,
  onPick,
  onCreate,
  createLabel = (q) => `Créer « ${q} »`,
  placeholder = "Rechercher…",
  minChars = 1,
}: {
  search: (q: string) => Promise<T[]>;
  label: (item: T) => string;
  onPick: (item: T) => unknown;
  onCreate?: (text: string) => unknown;
  createLabel?: (q: string) => string;
  placeholder?: string;
  /** Nombre de caractères avant de chercher ; 0 : la liste s'ouvre dès le clic dans le champ */
  minChars?: number;
}) {
  const [q, setQ] = useState("");
  const [options, setOptions] = useState<T[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  // Incrémenté à chaque clic dans le champ : relance la recherche (liste complète si minChars = 0)
  const [reload, setReload] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    if (!open) return;
    if (q.trim().length < minChars) return setOptions([]);
    const n = ++seq.current;
    const t = setTimeout(() => search(q.trim()).then((r) => n === seq.current && setOptions(r)), q.trim() ? 150 : 0);
    return () => clearTimeout(t);
  }, [q, reload]);

  const exact = options.some((o) => label(o).toLowerCase() === q.trim().toLowerCase());
  const entries: { text: string; run: () => unknown }[] = [
    ...options.map((o) => ({ text: label(o), run: () => onPick(o) })),
    ...(onCreate && q.trim() && !exact ? [{ text: createLabel(q.trim()), run: () => onCreate(q.trim()) }] : []),
  ];

  function choose(i: number) {
    entries[i]?.run();
    setQ("");
    setOptions([]);
    setActive(0);
  }

  return (
    <span className="autocomplete">
      <input
        value={q}
        placeholder={placeholder}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => (setOpen(true), setReload((r) => r + 1))}
        onClick={() => !open && (setOpen(true), setReload((r) => r + 1))}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, entries.length - 1));
          else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
          else if (e.key === "Enter" && entries.length) {
            e.preventDefault();
            choose(active);
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {open && entries.length > 0 && (
        <ul className="autocomplete-list">
          {entries.map((en, i) => (
            <li key={i} className={i === active ? "active" : ""} onMouseDown={(e) => (e.preventDefault(), choose(i))}>
              {en.text}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

/** Pastille avec bouton de suppression */
export function Chip({ children, onRemove, href }: { children: ReactNode; onRemove?: () => unknown; href?: string }) {
  return (
    <span className="tag">
      {href ? <a href={href}>{children}</a> : children}
      {onRemove && (
        <button type="button" className="chip-remove" onClick={onRemove} title="Retirer">
          ×
        </button>
      )}
    </span>
  );
}

export async function api<T = unknown>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json();
  if (!res.ok) throw new Error(data.issues?.map((i: { message: string }) => i.message).join(", ") ?? data.error ?? "Erreur");
  return data as T;
}
