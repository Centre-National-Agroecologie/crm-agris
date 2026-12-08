/**
 * Fiche personne (agriculteur et/ou conseiller) modifiable sur place : identité, localisation, structures,
 * thématiques, fermes connues (comme contact ou comme conseiller) avec carte, liens, projets, historique, statut.
 */
import { precisionWarning } from "@/lib/geo-rules";
import { countryName, isFrance, placeLabel } from "@/lib/countries";
import { useState } from "react";
import type { getPerson } from "@/lib/persons";
import { formatPhone } from "@/lib/normalize";
import FarmMap from "./FarmMap";
import HubspotPanel from "./HubspotPanel";
import { LinksEditor, SheetPhoto } from "./LinkCard";
import { api, Autocomplete, Chip, Editable } from "./inputs";
import { HistoryPanel, Icon, StatusPanel, fullName, searchJson } from "./shared";

type Person = NonNullable<Awaited<ReturnType<typeof getPerson>>>;
type Named = { id: number; name: string };
type TagOption = Named & { category: string };
type FarmOption = { id: number; name: string; city: string | null; department: string | null; country?: string | null };
type Geo = { label: string; postalCode: string; city: string; department: string | null; region?: string | null; lat: number; lng: number; precision: string; reliable: boolean; warning?: string };

const CATEGORY_LABELS: Record<string, string> = { atelier: "atelier", culture: "culture", levier: "levier", elevage: "élevage", sol: "sol", label: "label" };

const searchFarms = (q: string) => searchJson<{ items: FarmOption[] }>(`/api/farms?q=${encodeURIComponent(q)}&limit=15`).then((r) => r.items);
const farmLabel = (f: FarmOption) => f.name + (placeLabel(f) ? ` — ${placeLabel(f)}` : "");

export default function PersonSheet({ initial }: { initial: Person }) {
  const [person, setPerson] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  const reload = async () => setPerson(await api<Person>(`/api/persons/${person.id}`, "GET"));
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
  const patch = (body: Record<string, unknown>) => run(() => api(`/api/persons/${person.id}`, "PATCH", body));
  const field = (name: string) => (v: string) => patch({ [name]: v });
  const linkFarm = (as: "contact" | "advisor") => (f: FarmOption) =>
    run(() => api(`/api/farms/${f.id}/persons`, "POST", { as, person: { id: person.id, lastName: person.lastName } }));
  const unlinkFarm = (as: "contact" | "advisor", farm: { id: number; name: string }) =>
    confirm(`Retirer le lien avec ${farm.name} ? (la ferme n'est pas supprimée)`) && run(() => api(`/api/farms/${farm.id}/persons?personId=${person.id}&as=${as}`, "DELETE"));

  const active = person.status === "active";
  const name = fullName(person);
  const mapPoints = [
    ...person.farms.map(({ farm: f }) => ({ id: f.id, name: f.name, lat: f.lat, lng: f.lng })),
    ...person.advisedFarms.map(({ farm: f }) => ({ id: f.id, name: f.name, lat: f.lat, lng: f.lng })),
    ...(person.lat != null && person.lng != null ? [{ id: person.id, name, lat: person.lat, lng: person.lng, href: `/personnes/${person.id}`, color: "#1d4f91" }] : []),
  ];

  return (
    <div className="farm-sheet">
      {error && <p className="error">{error}</p>}

      <header className="sheet-header">
        <SheetPhoto links={person.links} />
        <h1>
          <Editable value={person.firstName} placeholder="Prénom" onSave={field("firstName")} /> <Editable value={person.lastName} onSave={field("lastName")} />
          {!active && <span className="badge-danger"> · ne plus solliciter{person.statusReason && ` (${person.statusReason})`}</span>}
        </h1>
        <div className="sheet-meta">
          {/* Une personne peut être agriculteur, conseiller, ou les deux */}
          <div className="roles">
            <span>
              <label className="check">
                <input type="checkbox" checked={person.isAdvisor} onChange={(e) => patch({ isAdvisor: e.target.checked })} /> Personne relais
              </label>
              {/* Hors du <label> : cliquer sur la fonction ne doit pas décocher la case */}
              {person.isAdvisor && (
                <>
                  {" · "}
                  <Editable value={person.jobTitle} placeholder="fonction (ex. conseiller grandes cultures)" onSave={field("jobTitle")} />
                </>
              )}
            </span>
            <label className="check">
              <input type="checkbox" checked={person.isFarmer} onChange={(e) => patch({ isFarmer: e.target.checked })} /> Agriculteur
            </label>
          </div>
          {placeLabel(person) && (
            <span>
              <Icon name="pin" /> {placeLabel(person)}
            </span>
          )}
        </div>
        <div className="sheet-description">
          <Editable value={person.description} onSave={field("description")} multiline placeholder="Ajouter une mini description…" />
        </div>
      </header>

      {person.reviewNote ? (
        <div className="review">
          <strong>À vérifier :</strong> <Editable value={person.reviewNote} onSave={field("reviewNote")} />{" "}
          <button type="button" className="secondary" onClick={() => patch({ reviewNote: "", note: `Vérifié : ${person.reviewNote}` })}>
            ✓ Marquer comme vérifiée
          </button>
        </div>
      ) : null}

      <div className="sheet-grid">
        <div className="sheet-main">
          <section className="card">
            <h3>Coordonnées</h3>
            <p>
              <span className="muted">Téléphone : </span>
              <Editable value={person.phone} type="tel" placeholder="—" display={formatPhone(person.phone)} onSave={field("phone")} />
              {" · "}
              <span className="muted">Email : </span>
              <Editable value={person.email} type="email" placeholder="—" onSave={field("email")} />
            </p>
            <p>
              <span className="muted">Adresse : </span>
              <Editable value={person.address} placeholder="—" onSave={field("address")} />
            </p>
            <p>
              <span className="muted">Localisation : </span>
              {[person.postalCode, person.city].filter(Boolean).join(" ") || <span className="muted">inconnue</span>}
              {person.department && <span className="muted"> ({person.department})</span>}
              {" · "}
              <span className="muted">Pays : </span>
              <Editable value={countryName(person.country)} placeholder="France" onSave={field("country")} />
              {!isFrance(person.country) && (
                <>
                  {" · "}
                  <span className="muted">Région : </span>
                  <Editable value={person.region} placeholder="—" onSave={field("region")} />
                </>
              )}
            </p>
            {precisionWarning(person.geoPrecision) && (
              <p className="muted geo-warning">
                {precisionWarning(person.geoPrecision)}. Suffisant pour la recherche par la carte ; adresse à préciser lors d'un contact.
              </p>
            )}
            <Autocomplete<Geo>
              placeholder="Changer la commune (recherche)…"
              minChars={3}
              search={(q) => searchJson(`/api/geocode?q=${encodeURIComponent(q)}&country=${person.country}`)}
              label={(g) => `${g.label} — ${g.precision}${g.reliable ? "" : " ⚠ douteux"}`}
              onPick={(g) =>
                patch({
                  ...(isFrance(person.country) ? {} : { region: g.region ?? "" }),
                  postalCode: g.postalCode,
                  city: g.city,
                  // Résultat douteux : le serveur recalcule un point (commune, département) à partir de la localisation
                  ...(g.reliable ? { lat: g.lat, lng: g.lng, geoPrecision: g.precision } : { lat: null, lng: null }),
                  note: g.warning ? `Localisation : ${g.warning}` : undefined,
                })
              }
            />
            <HubspotPanel person={person} onChanged={reload} />
            <div>
              <label>Notes</label>
              <Editable value={person.notes} multiline placeholder="—" onSave={field("notes")} />
            </div>
          </section>

          <section className="card">
            <h3>Structures et thématiques</h3>
            <div>
              {person.structures.map(({ structure: s }) => (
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
              createLabel={(q) => `Nouvelle structure « ${q} »`}
            />
            <h4>Thématiques</h4>
            <div>
              {person.tags.map(({ tag: t }) => (
                <Chip key={t.id} onRemove={() => patch({ removeTagIds: [t.id] })}>
                  {t.name}
                </Chip>
              ))}
            </div>
            <Autocomplete<TagOption>
              placeholder="+ ajouter (atelier, culture, levier…)"
              search={(q) => searchJson(`/api/tags?q=${encodeURIComponent(q)}`)}
              label={(t) => `${t.name} (${CATEGORY_LABELS[t.category] ?? t.category})`}
              onPick={(t) => patch({ addTags: [t.id] })}
              onCreate={(name) => patch({ addTags: [{ category: "levier", name }] })}
              createLabel={(q) => `Nouveau levier « ${q} »`}
            />
          </section>

          <section className="card">
            <h3>Fermes</h3>
            {(person.isAdvisor || person.advisedFarms.length > 0) && (
              <>
                <h4>Suivies comme personne relais ({person.advisedFarms.length})</h4>
                <ul>
                  {person.advisedFarms.map(({ farm: f }) => (
                    <li key={f.id}>
                      <a href={`/fermes/${f.id}`}>{f.name}</a>
                      {f.city && <span className="muted"> — {f.city}</span>}
                      {f.status !== "active" && <span className="badge-danger"> · ne plus solliciter</span>}{" "}
                      <button type="button" className="chip-remove" title="Retirer le lien" onClick={() => unlinkFarm("advisor", f)}>
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="inline-form">
                  <Autocomplete<FarmOption> placeholder="+ Ferme existante suivie…" minChars={2} search={searchFarms} label={farmLabel} onPick={linkFarm("advisor")} />
                  <a className="button secondary" href={`/fermes/nouvelle?source=${person.id}`}>
                    + Saisir une nouvelle ferme
                  </a>
                </div>
              </>
            )}
            <h4>Agriculteur sur ({person.farms.length})</h4>
            <ul>
              {person.farms.map(({ farm: f, role }) => (
                <li key={f.id}>
                  <a href={`/fermes/${f.id}`}>{f.name}</a>
                  {role && <span className="muted"> · {role}</span>}
                  {f.city && <span className="muted"> — {f.city}</span>}{" "}
                  <button type="button" className="chip-remove" title="Retirer le lien" onClick={() => unlinkFarm("contact", f)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <Autocomplete<FarmOption> placeholder="+ Contact d'une ferme existante…" minChars={2} search={searchFarms} label={farmLabel} onPick={linkFarm("contact")} />
          </section>

          <section className="card">
            <h3>Liens et projets</h3>
            <LinksEditor
              links={person.links}
              placeholder="Coller un lien (page Triple Performance, profil, vidéo…)"
              onAdd={(url) => patch({ addLinks: [{ url }] })}
              onRemove={(id) => patch({ removeLinkIds: [id] })}
            />
            <h4>Projets</h4>
            <div>
              {person.projects.map(({ project: p }) => (
                <Chip key={p.id} href={`/projets/${p.id}`} onRemove={() => patch({ removeProjectIds: [p.id] })}>
                  {p.name}
                </Chip>
              ))}
            </div>
            <Autocomplete<Named>
              placeholder="+ Ajouter à un projet"
              minChars={0}
              search={(q) =>
                searchJson<Named[]>(`/api/projects?limit=500&q=${encodeURIComponent(q)}`).then((r) => r.filter((p) => !person.projects.some(({ project }) => project.id === p.id)))
              }
              label={(p) => p.name}
              onPick={(p) => patch({ addProjects: [p.id] })}
              onCreate={(name) => patch({ addProjects: [name] })}
              createLabel={(q) => `Nouveau projet « ${q} »`}
            />
          </section>

          <HistoryPanel subjectType="person" subjectId={person.id} history={person.history} run={run} />
        </div>

        <aside className="sheet-side">
          {mapPoints.some((p) => p.lat != null) && <FarmMap farms={mapPoints} height={300} />}
          <StatusPanel
            status={person.status}
            contactProcedure={person.contactProcedure}
            hasReviewNote={!!person.reviewNote}
            what="cette personne"
            onPatch={patch}
            deleteWarning="La fiche, ses coordonnées, liens et son historique propre seront effacés. Ses fermes sont conservées et la suppression est notée dans leur historique."
            onDelete={async (note) => {
              await api(`/api/persons/${person.id}`, "DELETE", { note });
              location.href = "/personnes";
            }}
          />
        </aside>
      </div>
    </div>
  );
}
