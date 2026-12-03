/** Éléments partagés par les fiches ferme, personne et structure. */
import { useState } from "react";
import { formatPhone } from "@/lib/normalize";
import { api, Autocomplete } from "./inputs";

export type PersonOption = { id: number; firstName: string | null; lastName: string; email: string | null; phone: string | null; isAdvisor: boolean };
export type HistoryItem = { id: number; occurredAt: string | Date; kind: string; text: string | null; origin: string; authorName: string | null };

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
  updated: "Modification",
  status_changed: "Statut",
  merged: "Fusion",
  imported: "Import",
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
      label={(p) => fullName(p) + (p.email ? ` (${p.email})` : p.phone ? ` (${formatPhone(p.phone)})` : "") + (p.isAdvisor ? " · conseiller" : "")}
      onPick={(p) => onAdd({ id: p.id, lastName: p.lastName })}
      createLabel={(q) => `Nouvelle personne « ${q} »…`}
      onCreate={(q) => {
        const [first, ...rest] = q.split(" ");
        setDraft(rest.length ? { firstName: first!, lastName: rest.join(" "), phone: "", email: "" } : { firstName: "", lastName: q, phone: "", email: "" });
      }}
    />
  );
}

/** Historique d'une fiche, avec ajout manuel d'une interaction */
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
  return (
    <section className="card">
      <h3>Historique</h3>
      <form
        className="inline-form"
        onSubmit={async (e) => {
          e.preventDefault();
          await run(() => api("/api/history", "POST", { subjectType, subjectId, ...draft }));
          setDraft({ kind: "note", text: "" });
        }}
      >
        <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
          {["note", "call", "email", "meeting", "visit"].map((k) => (
            <option key={k} value={k}>
              {KIND_LABELS[k]}
            </option>
          ))}
        </select>
        <input required placeholder="Ajouter une interaction…" value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
        <button type="submit">Ajouter</button>
      </form>
      <ul className="history">
        {history.map((e) => (
          <li key={e.id}>
            <span className="muted">
              {fmtDate(e.occurredAt)} · {KIND_LABELS[e.kind] ?? e.kind} · {e.authorName ?? e.origin}
              {e.origin !== "web" && e.authorName ? ` (${e.origin})` : ""}
            </span>
            {e.text && <div>{e.text}</div>}
          </li>
        ))}
        {history.length === 0 && <li className="muted">Aucun événement.</li>}
      </ul>
    </section>
  );
}

/** Bloc statut : « ne plus solliciter » (avec raison) / réactiver, et signalement « à vérifier » */
export function StatusPanel({
  status,
  hasReviewNote,
  what,
  onPatch,
}: {
  status: string;
  hasReviewNote: boolean;
  what: string;
  onPatch: (body: Record<string, unknown>) => Promise<unknown>;
}) {
  const [reason, setReason] = useState<string | null>(null);
  return (
    <section className="card">
      <h3>Statut</h3>
      {status === "active" ? (
        reason === null ? (
          <button type="button" className="secondary" onClick={() => setReason("")}>
            Ne plus solliciter {what}…
          </button>
        ) : (
          <form
            className="inline-form"
            onSubmit={async (e) => {
              e.preventDefault();
              await onPatch({ status: "do_not_contact", statusReason: reason, note: reason });
              setReason(null);
            }}
          >
            <input autoFocus required placeholder="Raison" value={reason} onChange={(e) => setReason(e.target.value)} />
            <button type="submit">Confirmer</button>
            <button type="button" className="secondary" onClick={() => setReason(null)}>
              Annuler
            </button>
          </form>
        )
      ) : (
        <button type="button" className="secondary" onClick={() => onPatch({ status: "active", statusReason: "", note: "De nouveau sollicitable" })}>
          Réactiver (peut de nouveau être sollicité)
        </button>
      )}
      {!hasReviewNote && (
        <p>
          <button type="button" className="secondary" onClick={() => onPatch({ reviewNote: "À vérifier" })}>
            Signaler « à vérifier »
          </button>
        </p>
      )}
    </section>
  );
}
