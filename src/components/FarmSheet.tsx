/**
 * Fiche ferme modifiable sur place : chaque champ s'enregistre seul (clic, saisie, Entrée),
 * chaque modification est tracée dans l'historique, puis la fiche est rechargée.
 */
import { useState } from "react";
import type { getFarm } from "@/lib/farms";
import { formatPhone } from "@/lib/normalize";
import FarmMap from "./FarmMap";
import { api, Autocomplete, Chip, Editable } from "./inputs";

type Farm = NonNullable<Awaited<ReturnType<typeof getFarm>>>;
type FarmPatch = Record<string, unknown> & { note?: string };
type PersonOption = { id: number; firstName: string | null; lastName: string; email: string | null; phone: string | null; isAdvisor: boolean };
type Named = { id: number; name: string };
type Geo = { label: string; address: string; postalCode: string; city: string; inseeCode: string; department: string | null; lat: number; lng: number; precision: string; reliable: boolean; warning?: string };

const TAG_CATEGORIES = [
  ["atelier", "Ateliers (OTEX)"],
  ["culture", "Cultures"],
  ["elevage", "Élevages"],
  ["levier", "Caractéristiques et leviers"],
  ["materiel", "Parc matériel"],
  ["sol", "Sol"],
] as const;
const KIND_LABELS: Record<string, string> = {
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
const LINK_KINDS = [
  ["triple_performance", "Triple Performance"],
  ["website", "Site de la ferme"],
  ["article", "Article"],
  ["video", "Vidéo"],
  ["other", "Autre"],
] as const;

const fullName = (p: { firstName: string | null; lastName: string }) => [p.firstName, p.lastName].filter(Boolean).join(" ");
const fmtDate = (d: string | Date) => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
const toNumber = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));
const searchJson = <T,>(url: string) => fetch(url).then((r) => r.json() as Promise<T>);

/** Ajout d'une personne : existante (autocomplétion) ou nouvelle (petit formulaire) */
function AddPerson({ as, onAdd }: { as: "contact" | "advisor"; onAdd: (person: Record<string, unknown>) => Promise<unknown> }) {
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
      placeholder={as === "contact" ? "+ Ajouter un contact (nom, email, téléphone)" : "+ Ajouter un conseiller"}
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

export default function FarmSheet({ initial }: { initial: Farm }) {
  const [farm, setFarm] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [newLink, setNewLink] = useState({ url: "", label: "", kind: "other" });
  const [newEvent, setNewEvent] = useState({ kind: "note", text: "" });
  const [statusReason, setStatusReason] = useState<string | null>(null);

  const reload = async () => setFarm(await api<Farm>(`/api/farms/${farm.id}`, "GET"));
  /** Toute modification passe par ici : enregistrement, puis rechargement de la fiche (et de l'historique) */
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
  const patch = (body: FarmPatch) => run(() => api(`/api/farms/${farm.id}`, "PATCH", body));
  const field = (name: string) => (v: string) => patch({ [name]: v });
  const numberField = (name: string) => async (v: string) => {
    const n = toNumber(v);
    if (n !== null && Number.isNaN(n)) throw new Error("Nombre invalide");
    return patch({ [name]: n }); // null efface la valeur
  };
  const patchPerson = (id: number, body: Record<string, unknown>) => run(() => api(`/api/persons/${id}`, "PATCH", body));
  const addPerson = (as: "contact" | "advisor") => (person: Record<string, unknown>) => run(() => api(`/api/farms/${farm.id}/persons`, "POST", { as, person }));
  const removePerson = (as: "contact" | "advisor", personId: number, name: string) =>
    confirm(`Retirer ${name} de cette ferme ? (la personne n'est pas supprimée)`) && run(() => api(`/api/farms/${farm.id}/persons?personId=${personId}&as=${as}`, "DELETE"));

  const tagsOf = (cat: string) => farm.tags.filter((t) => t.tag.category === cat).map((t) => t.tag);
  const active = farm.status === "active";

  return (
    <div className="farm-sheet">
      {error && <p className="error">{error}</p>}

      <h1>
        <Editable value={farm.name} onSave={field("name")} />
        {!active && <span className="badge-danger"> · ne plus solliciter{farm.statusReason && ` (${farm.statusReason})`}</span>}
      </h1>

      {farm.reviewNote ? (
        <div className="review">
          <strong>À vérifier :</strong> <Editable value={farm.reviewNote} onSave={field("reviewNote")} />{" "}
          <button type="button" className="secondary" onClick={() => patch({ reviewNote: "", note: `Vérifié : ${farm.reviewNote}` })}>
            ✓ Marquer comme vérifiée
          </button>
        </div>
      ) : null}

      <div className="description">
        <Editable value={farm.description} onSave={field("description")} multiline placeholder="Ajouter une mini description…" />
      </div>

      <div className="sheet-grid">
        <div className="sheet-main">
          <section className="card">
            <h3>Contacts</h3>
            <table className="compact">
              <tbody>
                {farm.contacts.map(({ person: p }) => (
                  <tr key={p.id}>
                    <td>
                      <Editable value={p.firstName} placeholder="Prénom" onSave={(v) => patchPerson(p.id, { firstName: v })} />{" "}
                      <strong>
                        <Editable value={p.lastName} onSave={(v) => patchPerson(p.id, { lastName: v })} />
                      </strong>
                    </td>
                    <td>
                      <Editable value={p.phone} type="tel" placeholder="Téléphone" display={formatPhone(p.phone)} onSave={(v) => patchPerson(p.id, { phone: v })} />
                    </td>
                    <td>
                      <Editable value={p.email} type="email" placeholder="Email" onSave={(v) => patchPerson(p.id, { email: v })} />
                    </td>
                    <td className="actions">
                      <button type="button" className="chip-remove" title="Retirer de la ferme" onClick={() => removePerson("contact", p.id, fullName(p))}>
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {farm.contacts.length === 0 && farm.sourcePerson && <p className="muted">Pas de contact direct : passer par {fullName(farm.sourcePerson)}.</p>}
            <AddPerson as="contact" onAdd={addPerson("contact")} />

            <p>
              <span className="muted">Coordonnées de la ferme : </span>
              <Editable value={farm.phone} type="tel" placeholder="téléphone" display={formatPhone(farm.phone)} onSave={field("phone")} />
              {" · "}
              <Editable value={farm.email} type="email" placeholder="email" onSave={field("email")} />
            </p>

            <h4>Conseillers en lien</h4>
            <div>
              {farm.advisors.map(({ advisor: a }) => (
                <Chip key={a.id} onRemove={() => removePerson("advisor", a.id, fullName(a))}>
                  {fullName(a)}
                </Chip>
              ))}
            </div>
            <AddPerson as="advisor" onAdd={addPerson("advisor")} />

            <h4>Structures</h4>
            <div>
              {farm.structures.map(({ structure: s }) => (
                <Chip key={s.id} onRemove={() => patch({ removeStructureIds: [s.id] })}>
                  {s.name}
                </Chip>
              ))}
            </div>
            <Autocomplete<Named>
              placeholder="+ Ajouter une structure"
              search={(q) => searchJson(`/api/structures?q=${encodeURIComponent(q)}`)}
              label={(s) => s.name}
              onPick={(s) => patch({ addStructures: [s.id] })}
              onCreate={(name) => patch({ addStructures: [{ name }] })}
            />
            {farm.sourcePerson && (
              <p className="muted">
                Fiche obtenue grâce à {fullName(farm.sourcePerson)}
                {farm.sourcePerson.phone && ` · ${formatPhone(farm.sourcePerson.phone)}`}
                {farm.sourcePerson.email && ` · ${farm.sourcePerson.email}`}
              </p>
            )}
          </section>

          <section className="card">
            <h3>Exploitation</h3>
            <p>
              <span className="muted">Adresse : </span>
              {[farm.address, farm.postalCode, farm.city].filter(Boolean).join(" ") || <span className="muted">inconnue</span>}
              {farm.department && <span className="muted"> ({farm.department})</span>}
            </p>
            <Autocomplete<Geo>
              placeholder="Changer l'adresse (recherche)…"
              minChars={5}
              search={(q) => searchJson(`/api/geocode?q=${encodeURIComponent(q)}`)}
              label={(g) => `${g.label} — ${g.precision}${g.reliable ? "" : " ⚠ douteux"}`}
              onPick={(g) =>
                patch({
                  address: g.precision === "commune" ? "" : g.address,
                  postalCode: g.postalCode,
                  city: g.city,
                  inseeCode: g.inseeCode,
                  lat: g.lat,
                  lng: g.lng,
                  note: g.warning ? `Adresse : ${g.warning}` : undefined,
                })
              }
            />
            <div className="grid">
              <div>
                <label>Taille (ha)</label>
                <Editable value={farm.sizeHa} type="number" placeholder="—" onSave={numberField("sizeHa")} />
              </div>
              <div>
                <label>UTH</label>
                <Editable value={farm.uth} type="number" placeholder="—" onSave={numberField("uth")} />
              </div>
            </div>
            {TAG_CATEGORIES.map(([cat, label]) => (
              <div key={cat} className="tag-row">
                <label>{label}</label>
                {tagsOf(cat).map((t) => (
                  <Chip key={t.id} onRemove={() => patch({ removeTagIds: [t.id] })}>
                    {t.name}
                  </Chip>
                ))}
                <Autocomplete<Named>
                  placeholder="+ ajouter"
                  search={(q) => searchJson(`/api/tags?category=${cat}&q=${encodeURIComponent(q)}`)}
                  label={(t) => t.name}
                  onPick={(t) => patch({ addTags: [t.id] })}
                  onCreate={(name) => patch({ addTags: [{ category: cat, name }] })}
                />
              </div>
            ))}
            <div>
              <label>Particularités</label>
              <Editable value={farm.particularities} multiline placeholder="—" onSave={field("particularities")} />
            </div>
          </section>

          <section className="card">
            <h3>Liens et projets</h3>
            <ul>
              {farm.links.map((l) => (
                <li key={l.id}>
                  <a href={l.url} target="_blank" rel="noopener">
                    {l.label ?? l.url}
                  </a>{" "}
                  <span className="muted">({LINK_KINDS.find(([k]) => k === l.kind)?.[1]})</span>{" "}
                  <button type="button" className="chip-remove" title="Supprimer le lien" onClick={() => patch({ removeLinkIds: [l.id] })}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <form
              className="inline-form"
              onSubmit={async (e) => {
                e.preventDefault();
                await patch({ addLinks: [{ url: newLink.url, label: newLink.label || undefined, kind: newLink.kind }] });
                setNewLink({ url: "", label: "", kind: "other" });
              }}
            >
              <input type="url" required placeholder="https://…" value={newLink.url} onChange={(e) => setNewLink({ ...newLink, url: e.target.value })} />
              <input placeholder="Libellé" value={newLink.label} onChange={(e) => setNewLink({ ...newLink, label: e.target.value })} />
              <select value={newLink.kind} onChange={(e) => setNewLink({ ...newLink, kind: e.target.value })}>
                {LINK_KINDS.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
              <button type="submit">Ajouter le lien</button>
            </form>

            <h4>Projets</h4>
            <div>
              {farm.projects.map(({ project: p }) => (
                <Chip key={p.id} onRemove={() => patch({ removeProjectIds: [p.id] })}>
                  {p.name}
                </Chip>
              ))}
            </div>
            <Autocomplete<Named>
              placeholder="+ Ajouter à un projet"
              search={(q) => searchJson(`/api/projects?q=${encodeURIComponent(q)}`)}
              label={(p) => p.name}
              onPick={(p) => patch({ addProjects: [p.id] })}
              onCreate={(name) => patch({ addProjects: [name] })}
              createLabel={(q) => `Nouveau projet « ${q} »`}
            />
          </section>

          <section className="card">
            <h3>Historique</h3>
            <form
              className="inline-form"
              onSubmit={async (e) => {
                e.preventDefault();
                await run(() => api("/api/history", "POST", { subjectType: "farm", subjectId: farm.id, ...newEvent }));
                setNewEvent({ kind: "note", text: "" });
              }}
            >
              <select value={newEvent.kind} onChange={(e) => setNewEvent({ ...newEvent, kind: e.target.value })}>
                {["note", "call", "email", "meeting", "visit"].map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABELS[k]}
                  </option>
                ))}
              </select>
              <input required placeholder="Ajouter une interaction…" value={newEvent.text} onChange={(e) => setNewEvent({ ...newEvent, text: e.target.value })} />
              <button type="submit">Ajouter</button>
            </form>
            <ul className="history">
              {farm.history.map((e) => (
                <li key={e.id}>
                  <span className="muted">
                    {fmtDate(e.occurredAt)} · {KIND_LABELS[e.kind] ?? e.kind} · {e.authorName ?? e.origin}
                    {e.origin !== "web" && e.authorName ? ` (${e.origin})` : ""}
                  </span>
                  {e.text && <div>{e.text}</div>}
                </li>
              ))}
            </ul>
          </section>
        </div>

        <aside className="sheet-side">
          {farm.lat != null && farm.lng != null && <FarmMap farms={[{ id: farm.id, name: farm.name, lat: farm.lat, lng: farm.lng }]} height={300} />}
          <section className="card">
            <h3>Statut</h3>
            {active ? (
              statusReason === null ? (
                <button type="button" className="secondary" onClick={() => setStatusReason("")}>
                  Ne plus solliciter cette ferme…
                </button>
              ) : (
                <form
                  className="inline-form"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await patch({ status: "do_not_contact", statusReason, note: statusReason });
                    setStatusReason(null);
                  }}
                >
                  <input autoFocus required placeholder="Raison (ex. ferme arrêtée)" value={statusReason} onChange={(e) => setStatusReason(e.target.value)} />
                  <button type="submit">Confirmer</button>
                  <button type="button" className="secondary" onClick={() => setStatusReason(null)}>
                    Annuler
                  </button>
                </form>
              )
            ) : (
              <button type="button" className="secondary" onClick={() => patch({ status: "active", statusReason: "", note: "Ferme de nouveau sollicitable" })}>
                Réactiver (peut de nouveau être sollicitée)
              </button>
            )}
            {!farm.reviewNote && (
              <p>
                <button type="button" className="secondary" onClick={() => patch({ reviewNote: "À vérifier" })}>
                  Signaler « à vérifier »
                </button>
              </p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
