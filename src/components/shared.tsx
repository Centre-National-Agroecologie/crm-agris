/** Éléments partagés par les fiches ferme, personne et structure. */
import { useRef, useState } from "react";
import { interactionHistoryKinds, interactionKinds } from "@/lib/history-kinds";
import type { HistoryDetail } from "@/lib/history-format";
import { formatPhone } from "@/lib/normalize";
import { api, Autocomplete, Editable } from "./inputs";

export type PersonOption = { id: number; firstName: string | null; lastName: string; email: string | null; phone: string | null; isAdvisor: boolean };
export type HistoryItem = { id: number; occurredAt: string | Date; kind: string; text: string | null; origin: string; authorName: string | null; details?: HistoryDetail[] };

export const fullName = (p: { firstName: string | null; lastName: string }) => [p.firstName, p.lastName].filter(Boolean).join(" ");
export const fmtDate = (d: string | Date | null | undefined) => (d ? new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "");
export const searchJson = <T,>(url: string) => fetch(url).then((r) => r.json() as Promise<T>);

export const KIND_LABELS: Record<string, string> = {
  note: "Note",
  call: "Appel",
  email: "Email",
  meeting: "Rencontre",
  visit: "Visite",
  created: "Création",
  updated: "Ajout de données dans la fiche",
  status_changed: "Statut",
  merged: "Fusion",
  imported: "Import",
  deleted: "Suppression",
  publication: "Publication",
};

/** Ajout d'une personne : existante (autocomplétion) ou nouvelle (petit formulaire) */
export function AddPerson({ placeholder, onAdd }: { placeholder: string; onAdd: (person: Record<string, unknown>) => Promise<unknown> }) {
  const [draft, setDraft] = useState<{ firstName: string; lastName: string; phone: string; email: string } | null>(null);
  if (draft) {
    return (
      <form
        className="inline-form"
        onSubmit={async (e) => {
          e.preventDefault();
          await onAdd(draft);
          setDraft(null);
        }}
      >
        <input placeholder="Prénom" value={draft.firstName} onChange={(e) => setDraft({ ...draft, firstName: e.target.value })} />
        <input placeholder="Nom *" required value={draft.lastName} onChange={(e) => setDraft({ ...draft, lastName: e.target.value })} />
        <input placeholder="Téléphone" type="tel" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
        <input placeholder="Email" type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
        <button type="submit">Ajouter</button>
        <button type="button" className="secondary" onClick={() => setDraft(null)}>
          Annuler
        </button>
      </form>
    );
  }
  return (
    <Autocomplete<PersonOption>
      placeholder={placeholder}
      minChars={2}
      search={(q) => searchJson(`/api/persons?q=${encodeURIComponent(q)}`)}
      label={(p) => fullName(p) + (p.email ? ` (${p.email})` : p.phone ? ` (${formatPhone(p.phone)})` : "") + (p.isAdvisor ? " · personne relais" : "")}
      onPick={(p) => onAdd({ id: p.id, lastName: p.lastName })}
      createLabel={(q) => `Nouvelle personne « ${q} »…`}
      onCreate={(q) => {
        const [first, ...rest] = q.split(" ");
        setDraft(rest.length ? { firstName: first!, lastName: rest.join(" "), phone: "", email: "" } : { firstName: "", lastName: q, phone: "", email: "" });
      }}
    />
  );
}

/** Historique d'une fiche en deux blocs : interactions (saisie manuelle) puis modifications (tracées automatiquement) */
export function HistoryPanel({
  subjectType,
  subjectId,
  history,
  run,
}: {
  subjectType: "farm" | "person" | "structure" | "project";
  subjectId: number;
  history: HistoryItem[];
  run: (action: () => Promise<unknown>) => Promise<unknown>;
}) {
  const [draft, setDraft] = useState({ kind: "note", text: "" });
  const isInteraction = (e: HistoryItem) => (interactionHistoryKinds as readonly string[]).includes(e.kind);
  const interactions = history.filter(isInteraction);
  const modifications = history.filter((e) => !isInteraction(e));
  return (
    <>
      <section className="card">
        <h3>Historique d'interaction</h3>
        <form
          className="inline-form"
          onSubmit={async (e) => {
            e.preventDefault();
            await run(() => api("/api/history", "POST", { subjectType, subjectId, ...draft }));
            setDraft({ kind: "note", text: "" });
          }}
        >
          <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
            {interactionKinds.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
          <input required placeholder="Ajouter une interaction…" value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
          <button type="submit">Ajouter</button>
        </form>
        <HistoryList items={interactions} empty="Aucune interaction." />
      </section>
      <section className="card">
        <h3>Historique de modification</h3>
        <HistoryList items={modifications} empty="Aucune modification." />
      </section>
    </>
  );
}

function HistoryList({ items, empty }: { items: HistoryItem[]; empty: string }) {
  return (
    <ul className="history">
      {items.map((e) => (
        <li key={e.id}>
          <span className="muted">
            {fmtDate(e.occurredAt)} · {KIND_LABELS[e.kind] ?? e.kind} · {e.authorName ?? e.origin}
            {e.origin !== "web" && e.authorName ? ` (${e.origin})` : ""}
          </span>
          {e.text && <div>{e.text}</div>}
          {e.details && e.details.length > 0 && (
            <ul className="history-details">
              {e.details.map((d, i) => (
                <HistoryDetailLine key={i} detail={d} />
              ))}
            </ul>
          )}
        </li>
      ))}
      {items.length === 0 && <li className="muted">{empty}</li>}
    </ul>
  );
}

/** Une ligne du détail d'une modification ; texte sur plusieurs lignes ou long : avant et après l'un sous l'autre */
function HistoryDetailLine({ detail: d }: { detail: HistoryDetail }) {
  if (d.value !== undefined) {
    return (
      <li>
        {d.label} : {d.value}
      </li>
    );
  }
  const long = [d.from, d.to].some((v) => v && (v.includes("\n") || v.length > 80));
  if (!long) {
    return (
      <li>
        {d.label} : <span className={d.from === "(vide)" ? "muted" : "before"}>{d.from}</span> → <span className="after">{d.to}</span>
      </li>
    );
  }
  return (
    <li>
      {d.label} :
      <div className="change-block before">
        <small>Avant</small>
        {d.from}
      </div>
      <div className="change-block after">
        <small>Après</small>
        {d.to}
      </div>
    </li>
  );
}

/** Bloc statut : procédure de contact, « ne plus solliciter » (avec raison) / réactiver, signalement « à vérifier » et suppression définitive */
export function StatusPanel({
  status,
  contactProcedure,
  hasReviewNote,
  what,
  onPatch,
  onDelete,
  deleteWarning,
}: {
  status: string;
  /** Comment contacter la ferme ou la personne (texte libre) */
  contactProcedure: string | null;
  hasReviewNote: boolean;
  what: string;
  onPatch: (body: Record<string, unknown>) => Promise<unknown>;
  /** Suppression définitive (motif facultatif) ; absent = pas de bouton */
  onDelete?: (note: string) => Promise<unknown>;
  /** Ce que la suppression efface et ce qu'elle garde, affiché avant de confirmer */
  deleteWarning?: string;
}) {
  // null : pas de saisie en cours ; chaîne : interrupteur « sollicitable » en cours de désactivation (raison demandée)
  const [reason, setReason] = useState<string | null>(null);
  // null : pas de suppression en cours ; chaîne : motif de la suppression en cours de confirmation
  const [deleting, setDeleting] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const active = status === "active";
  return (
    <section className="card">
      <h3>Statut</h3>
      <div className="contact-procedure">
        <span className="toggle-label">Procédure de contact</span>
        <Editable
          boxed
          multiline
          value={contactProcedure}
          placeholder={`Comment contacter ${what} (passer par…, horaires, canal préféré)`}
          onSave={(v) => onPatch({ contactProcedure: v })}
        />
      </div>
      <Toggle
        checked={active && reason === null}
        label="Peut être sollicité"
        hint={active ? `On peut proposer ${what} pour une sollicitation` : `Ne plus solliciter ${what}`}
        onChange={(on) => (on ? (reason !== null ? setReason(null) : onPatch({ status: "active", statusReason: "", note: "De nouveau sollicitable" })) : setReason(""))}
      />
      {reason !== null && (
        <form
          className="inline-form toggle-reason"
          onSubmit={async (e) => {
            e.preventDefault();
            await onPatch({ status: "do_not_contact", statusReason: reason, note: reason });
            setReason(null);
          }}
        >
          <input autoFocus required placeholder="Raison (refus, retraite…)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button type="submit">Confirmer</button>
          <button type="button" className="secondary" onClick={() => setReason(null)}>
            Annuler
          </button>
        </form>
      )}
      <div className="status-row">
        <span className="toggle-label">Vérification</span>
        <Segmented
          value={hasReviewNote ? "review" : "ok"}
          options={[
            ["review", "À vérifier"],
            ["ok", "Vérifiée"],
          ]}
          onChange={(v) => onPatch(v === "review" ? { reviewNote: "À vérifier" } : { reviewNote: "", note: "Vérifié" })}
        />
      </div>
      {onDelete &&
        (deleting === null ? (
          <button type="button" className="secondary danger-outline" onClick={() => setDeleting("")}>
            <Icon name="trash" />
            Supprimer {what}…
          </button>
        ) : (
          <form
            className="delete-confirm"
            onSubmit={async (e) => {
              e.preventDefault();
              setDeleteError(null);
              try {
                await onDelete(deleting);
              } catch (err) {
                setDeleteError((err as Error).message);
              }
            }}
          >
            <p>
              <strong>Supprimer définitivement {what} ?</strong> {deleteWarning}
            </p>
            <p className="muted">Si {what} ne doit simplement plus être sollicitée, désactivez plutôt « Peut être sollicité ».</p>
            <input autoFocus placeholder="Motif (facultatif : doublon, demande d'effacement…)" value={deleting} onChange={(e) => setDeleting(e.target.value)} />
            {deleteError && <p className="error">{deleteError}</p>}
            <div className="actions">
              <button type="submit" className="danger">
                Supprimer
              </button>
              <button type="button" className="secondary" onClick={() => setDeleting(null)}>
                Annuler
              </button>
            </div>
          </form>
        ))}
    </section>
  );
}

/** En-tête des pages de recherche : titre à gauche, export Excel (filtres en cours) et création à droite */
export function SearchHeader({ title, exportHref, newHref, newLabel }: { title: string; exportHref: string; newHref: string; newLabel: string }) {
  return (
    <div className="page-header">
      <h1>{title}</h1>
      <div className="page-actions">
        <a className="button secondary" href={exportHref}>
          Export Excel
        </a>
        <a className="button" href={newHref}>
          {newLabel}
        </a>
      </div>
    </div>
  );
}

/** Recherche plein texte au-dessus des résultats, avec le nombre de résultats en petit dessous */
export function SearchBox({ value, onChange, placeholder, count }: { value: string; onChange: (q: string) => void; placeholder: string; count: string }) {
  return (
    <div className="search-box">
      <input type="search" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      <small className="muted">{count}</small>
    </div>
  );
}

/** Critère de recherche actif, affiché en badge au-dessus des résultats */
export type ActiveFilter = { key: string; label: string; onRemove: () => void };

/** Badges des critères cochés (un clic les retire) et « Tout effacer » quand il y en a plusieurs */
export function ActiveFilters({ filters, onClear }: { filters: ActiveFilter[]; onClear: () => void }) {
  if (!filters.length) return null;
  return (
    <div className="active-filters">
      {filters.map((f) => (
        <button key={f.key} type="button" className="active-filter" title="Retirer ce critère" onClick={f.onRemove}>
          {f.label}
          <span aria-hidden="true">×</span>
        </button>
      ))}
      {filters.length > 1 && (
        <button type="button" className="facet-clear" onClick={onClear}>
          Tout effacer
        </button>
      )}
    </div>
  );
}

/** Libellés déjà vus (critère coché dont la valeur n'apparaît plus dans les facettes) */
export function useLabels<K>() {
  const ref = useRef(new Map<K, string>());
  return {
    remember: (key: K, label: string) => void ref.current.set(key, label),
    get: (key: K, fallback: string) => ref.current.get(key) ?? fallback,
  };
}

/** Bouton segmenté : choix exclusif entre quelques valeurs */
export function Segmented<V extends string>({ value, options, onChange }: { value: V; options: [V, string][]; onChange: (v: V) => void }) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map(([v, label]) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} className={v === value ? `active seg-${v}` : `seg-${v}`} onClick={() => v !== value && onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Interrupteur on/off (case à cocher stylée), avec libellé et explication */
export function Toggle({ checked, label, hint, onChange }: { checked: boolean; label: string; hint?: string; onChange: (on: boolean) => void }) {
  return (
    <label className="toggle">
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden="true" />
      <span className="toggle-text">
        <span className="toggle-label">{label}</span>
        {hint && <span className="toggle-hint">{hint}</span>}
      </span>
    </label>
  );
}

const ICONS = {
  pin: "M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0z",
  mail: "M3 5h18v14H3zm0 1 9 7 9-7",
  phone: "M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z",
  farm: "M3 21V10l9-6 9 6v11h-6v-6H9v6z",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-14v5l3 2",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  play: "M8 5v14l11-7z",
};

/** Petite icône en ligne (trait, couleur du texte) */
export function Icon({ name }: { name: keyof typeof ICONS }) {
  const filled = name === "pin" || name === "user" || name === "farm" || name === "play";
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" fill={filled ? "currentColor" : "none"} stroke={filled ? "none" : "currentColor"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={ICONS[name]} fillRule="evenodd" />
    </svg>
  );
}
