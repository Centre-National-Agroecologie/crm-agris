/**
 * Fiche ferme modifiable sur place : chaque champ s'enregistre seul (clic, saisie, Entrée),
 * chaque modification est tracée dans l'historique, puis la fiche est rechargée.
 */
import { precisionWarning } from "@/lib/geo-rules";
import { countryName, isFrance, placeLabel } from "@/lib/countries";
import { useState } from "react";
import type { getFarm } from "@/lib/farms";
import { formatPhone } from "@/lib/normalize";
import FarmMap from "./FarmMap";
import { LinksEditor, SheetPhoto } from "./LinkCard";
import { api, Autocomplete, Chip, Editable } from "./inputs";
import { AddPerson, HistoryPanel, Icon, StatusPanel, fullName, searchJson } from "./shared";

type Farm = NonNullable<Awaited<ReturnType<typeof getFarm>>>;
type FarmPatch = Record<string, unknown> & { note?: string };
type Named = { id: number; name: string };
type Geo = { label: string; address: string; postalCode: string; city: string; inseeCode: string; department: string | null; region?: string | null; lat: number; lng: number; precision: string; reliable: boolean; warning?: string };

const TAG_CATEGORIES = [
  ["atelier", "Ateliers (OTEX)"],
  ["culture", "Cultures"],
  ["elevage", "Élevages"],
  ["levier", "Caractéristiques et leviers"],
  ["sol", "Sol"],
  ["label", "Labels et cahiers des charges"],
] as const;

const toNumber = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));

export default function FarmSheet({ initial }: { initial: Farm }) {
  const [farm, setFarm] = useState(initial);
  const [error, setError] = useState<string | null>(null);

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

      <header className="sheet-header">
        <SheetPhoto links={farm.links} />
        <h1>
          <Editable value={farm.name} onSave={field("name")} />
        </h1>
        <div className="sheet-meta">
          {placeLabel(farm) && (
            <span>
              <Icon name="pin" /> {placeLabel(farm)}
            </span>
          )}
          {farm.sizeHa != null && <span>{farm.sizeHa} ha</span>}
          {[...tagsOf("atelier"), ...tagsOf("label")].map((t) => (
            <span key={t.id} className="chip primary static">
              {t.name}
            </span>
          ))}
          {!active && <span className="pill danger">Ne plus solliciter{farm.statusReason && ` · ${farm.statusReason}`}</span>}
        </div>
        <div className="sheet-description">
          <Editable value={farm.description} onSave={field("description")} multiline placeholder="Ajouter une mini description…" />
        </div>
      </header>

      {farm.reviewNote ? (
        <div className="review">
          <strong>À vérifier :</strong> <Editable value={farm.reviewNote} onSave={field("reviewNote")} />{" "}
          <button type="button" className="secondary" onClick={() => patch({ reviewNote: "", note: `Vérifié : ${farm.reviewNote}` })}>
            ✓ Marquer comme vérifiée
          </button>
        </div>
      ) : null}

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
                    <td className="see-sheet">
                      <a href={`/personnes/${p.id}`}>Voir la fiche</a>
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
            <AddPerson placeholder="+ Ajouter un contact (nom, email, téléphone)" onAdd={addPerson("contact")} />

            <p>
              <span className="muted">Coordonnées de la ferme : </span>
              <Editable value={farm.phone} type="tel" placeholder="téléphone" display={formatPhone(farm.phone)} onSave={field("phone")} />
              {" · "}
              <Editable value={farm.email} type="email" placeholder="email" onSave={field("email")} />
            </p>

            <h4>Personnes relais</h4>
            <div>
              {farm.advisors.map(({ advisor: a }) => (
                <Chip key={a.id} href={`/personnes/${a.id}`} onRemove={() => removePerson("advisor", a.id, fullName(a))}>
                  {fullName(a)}
                </Chip>
              ))}
            </div>
            <AddPerson placeholder="+ Ajouter une personne relais" onAdd={addPerson("advisor")} />

            <h4>Structures</h4>
            <div>
              {farm.structures.map(({ structure: s }) => (
                <Chip key={s.id} href={`/structures/${s.id}`} onRemove={() => patch({ removeStructureIds: [s.id] })}>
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
            <div className="grid">
              <div>
                <label>Pays</label>
                <Editable boxed value={countryName(farm.country)} placeholder="France" onSave={field("country")} />
              </div>
              {!isFrance(farm.country) && (
                <div>
                  <label>Région, province ou État</label>
                  <Editable boxed value={farm.region} placeholder="—" onSave={field("region")} />
                </div>
              )}
            </div>
            {precisionWarning(farm.geoPrecision) && (
              <p className="muted geo-warning">
                {precisionWarning(farm.geoPrecision)}. Suffisant pour la recherche par la carte ; adresse à préciser lors d'un contact.
              </p>
            )}
            <Autocomplete<Geo>
              placeholder="Changer l'adresse (recherche)…"
              minChars={5}
              search={(q) => searchJson(`/api/geocode?q=${encodeURIComponent(q)}&country=${farm.country}`)}
              label={(g) => `${g.label} — ${g.precision}${g.reliable ? "" : " ⚠ douteux"}`}
              onPick={(g) =>
                patch({
                  ...(isFrance(farm.country) ? {} : { region: g.region ?? "" }),
                  address: ["commune", "region", "pays"].includes(g.precision) ? "" : g.address,
                  postalCode: g.postalCode,
                  city: g.city,
                  inseeCode: g.inseeCode,
                  lat: g.lat,
                  lng: g.lng,
                  geoPrecision: g.precision,
                  note: g.warning ? `Adresse : ${g.warning}` : undefined,
                })
              }
            />
            <div className="grid">
              <div>
                <label>Surface (ha)</label>
                <Editable boxed value={farm.sizeHa} type="number" placeholder="—" onSave={numberField("sizeHa")} />
              </div>
              <div>
                <label>UTH</label>
                <Editable boxed value={farm.uth} type="number" placeholder="—" onSave={numberField("uth")} />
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
                  minChars={0}
                  search={(q) =>
                    searchJson<Named[]>(`/api/tags?category=${cat}&q=${encodeURIComponent(q)}`).then((r) => r.filter((t) => !tagsOf(cat).some((x) => x.id === t.id)))
                  }
                  label={(t) => t.name}
                  onPick={(t) => patch({ addTags: [t.id] })}
                  onCreate={(name) => patch({ addTags: [{ category: cat, name }] })}
                />
              </div>
            ))}
            <div>
              <label>Parc matériel</label>
              <Editable
                boxed
                value={farm.equipment}
                multiline
                placeholder="Un matériel par ligne, avec marque et modèle (ex. Semoir Amazone Condor 12 m)…"
                onSave={field("equipment")}
              />
            </div>
            <div>
              <label>Particularités</label>
              <Editable boxed value={farm.particularities} multiline placeholder="Ajouter des particularités…" onSave={field("particularities")} />
            </div>
          </section>

          <section className="card">
            <h3>Liens et projets</h3>
            <LinksEditor links={farm.links} onAdd={(url) => patch({ addLinks: [{ url }] })} onRemove={(id) => patch({ removeLinkIds: [id] })} />

            <h4>Projets</h4>
            {farm.projects.length > 0 && (
              <ul className="project-rows">
                {farm.projects.map(({ project: p, note }) => (
                  <li key={p.id}>
                    <Chip href={`/projets/${p.id}`} onRemove={() => patch({ removeProjectIds: [p.id] })}>
                      {p.name}
                    </Chip>
                    <Editable value={note} placeholder="Ajouter un commentaire…" onSave={(v) => patch({ projectNotes: [{ projectId: p.id, note: v }] })} />
                  </li>
                ))}
              </ul>
            )}
            <Autocomplete<Named>
              placeholder="+ Ajouter à un projet"
              minChars={0}
              search={(q) =>
                searchJson<Named[]>(`/api/projects?limit=500&q=${encodeURIComponent(q)}`).then((r) => r.filter((p) => !farm.projects.some(({ project }) => project.id === p.id)))
              }
              label={(p) => p.name}
              onPick={(p) => patch({ addProjects: [p.id] })}
              onCreate={(name) => patch({ addProjects: [name] })}
              createLabel={(q) => `Nouveau projet « ${q} »`}
            />
          </section>

          <HistoryPanel subjectType="farm" subjectId={farm.id} history={farm.history} run={run} />
        </div>

        <aside className="sheet-side">
          {farm.lat != null && farm.lng != null && <FarmMap farms={[{ id: farm.id, name: farm.name, lat: farm.lat, lng: farm.lng }]} height={300} />}
          <StatusPanel
            status={farm.status}
            contactProcedure={farm.contactProcedure}
            hasReviewNote={!!farm.reviewNote}
            what="cette ferme"
            onPatch={patch}
            deleteWarning="La fiche, ses tags, liens, projets et son historique propre seront effacés. Les personnes (contacts, personnes relais) sont conservées et la suppression est notée dans leur historique."
            onDelete={async (note) => {
              await api(`/api/farms/${farm.id}`, "DELETE", { note });
              location.href = "/fermes";
            }}
          />
        </aside>
      </div>
    </div>
  );
}
