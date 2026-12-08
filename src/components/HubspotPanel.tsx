/**
 * HubSpot, dans le bloc Coordonnées de la fiche personne : contact HubSpot de même nom et prénom (ou de même email),
 * dont le prénom, le nom, l'email, le téléphone et l'adresse sont comparés à la fiche. L'utilisateur reprend une valeur de HubSpot dans la fiche
 * (« ← Reprendre »), ou complète HubSpot avec celle du CRM (« Envoyer → »). Rechargé après chaque modification.
 * Tant qu'aucun contact n'est lié, tous les candidats sont affichés (un bloc chacun) ; ensuite seul le contact lié.
 * Toute action sur un contact (lier, reprendre, envoyer) le lie à la fiche. Sans contact lié, on peut aussi créer le
 * contact HubSpot à partir de la fiche.
 */
import { useEffect, useState } from "react";
import { countryName } from "@/lib/countries";
import { isAddressField, type FieldComparison, type HubspotContact, type HubspotField } from "@/lib/hubspot-rules";
import { formatPhone } from "@/lib/normalize";
import { api } from "./inputs";

type Contact = HubspotContact & { url: string; linked: boolean; comparison: Record<HubspotField, FieldComparison> };
type Matches = { configured: false; contacts: [] } | { configured: true; linkedMissing: boolean; contacts: Contact[] };
type Action = { contactId: string; pull?: Record<string, string>; push?: string[] } | { create: true };

const FIELDS = [
  ["firstName", "Prénom"],
  ["lastName", "Nom"],
  ["email", "Email"],
  ["phone", "Téléphone"],
  ["address", "Adresse"],
  ["postalCode", "Code postal"],
  ["city", "Commune"],
  ["country", "Pays"],
] as const satisfies readonly (readonly [HubspotField, string])[];
type Field = (typeof FIELDS)[number][0];
/** Adresse (rue, code postal, commune, pays) : lignes affichées seulement si l'une des deux fiches a une valeur */
const show = (field: Field, v: string | null) => (v ? (field === "phone" ? formatPhone(v) || v : field === "country" ? countryName(v) : v) : null);
const SOURCE_LABELS: Record<string, string> = { phone: "fixe", mobilephone: "mobile" };
/** Nom tel que saisi dans HubSpot (fautes comprises : on peut les corriger d'un côté ou de l'autre) */
const contactName = (c: HubspotContact) => [c.firstName, c.lastName].filter(Boolean).join(" ") || `Contact #${c.id}`;
/** HubSpot a moins ou autre chose que la fiche (à compléter) ; ou seulement des valeurs absentes de la fiche (à reprendre) */
const toPush = (c: Contact) => FIELDS.some(([f]) => ["crm_only", "different"].includes(c.comparison[f].status));
const toPull = (c: Contact) => FIELDS.some(([f]) => c.comparison[f].status === "hubspot_only");

export default function HubspotPanel({
  person,
  onChanged,
}: {
  person: {
    id: number;
    firstName: string | null;
    lastName: string;
    email: string | null;
    phone: string | null;
    address: string | null;
    postalCode: string | null;
    city: string | null;
    country: string;
    hubspotContactId: string | null;
  };
  /** Recharge la fiche après une reprise de valeurs */
  onChanged: () => Promise<unknown>;
}) {
  const [matches, setMatches] = useState<Matches | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showOthers, setShowOthers] = useState(false);

  const load = () =>
    api<Matches>(`/api/persons/${person.id}/hubspot`, "GET")
      .then((m) => (setMatches(m), setError(null)))
      .catch((e: Error) => setError(e.message));
  useEffect(() => {
    load();
  }, [person.id, person.firstName, person.lastName, person.email, person.phone, person.address, person.postalCode, person.city, person.country, person.hubspotContactId]);

  async function act(body: Action) {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/persons/${person.id}/hubspot`, "POST", body);
      setShowOthers(false);
      if ("create" in body || body.pull) await onChanged();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (matches && !matches.configured) return null;
  const contacts = matches?.contacts ?? [];
  const linked = contacts.find((c) => c.linked);
  // Tant qu'aucun contact n'est lié, tous les candidats sont affichés ; ensuite seul le contact lié (les autres repliés)
  const shown = linked ? [linked] : contacts;
  const others = linked ? contacts.filter((c) => c !== linked) : [];
  const block = (c: Contact) => <ContactBlock key={c.id} contact={c} busy={busy} act={act} />;

  return (
    <div className="hubspot">
      {(!matches || contacts.length === 0 || error) && (
        <div className="hubspot-box">
          <div className="hubspot-title">
            <span className="hubspot-brand">HubSpot</span>
            {!matches && !error && <span className="muted">recherche…</span>}
            {matches && contacts.length === 0 && <span className="muted">aucun contact à ce nom</span>}
          </div>
          {error && <p className="error">{error}</p>}
          {matches && contacts.length === 0 && (
            <div className="hubspot-actions">
              <button type="button" className="secondary small" disabled={busy} onClick={() => act({ create: true })}>
                Créer le contact dans HubSpot
              </button>
            </div>
          )}
        </div>
      )}
      {matches?.configured && matches.linkedMissing && <p className="muted">Le contact HubSpot lié à cette fiche n'existe plus.</p>}
      {!linked && contacts.length > 1 && (
        <p className="hubspot-choice">
          {contacts.length} contacts HubSpot correspondent : lier celui qui correspond à cette personne.
        </p>
      )}
      {shown.map(block)}
      {!linked && contacts.length > 0 && (
        <button
          type="button"
          className="link-button hubspot-create"
          disabled={busy}
          onClick={() =>
            confirm(`Aucun de ces ${contacts.length > 1 ? `${contacts.length} contacts` : "contacts"} n'est cette personne : créer un nouveau contact HubSpot à partir de la fiche ?`) &&
            act({ create: true })
          }
        >
          Aucun ne correspond : créer un nouveau contact HubSpot
        </button>
      )}
      {others.length > 0 && (
        <>
          <button type="button" className="link-button hubspot-others-toggle" onClick={() => setShowOthers(!showOthers)}>
            {showOthers ? "Masquer les autres contacts" : `${others.length} autre${others.length > 1 ? "s" : ""} contact${others.length > 1 ? "s" : ""} HubSpot possible${others.length > 1 ? "s" : ""}`}
          </button>
          {showOthers && others.map(block)}
        </>
      )}
    </div>
  );
}

/** Un contact HubSpot : en-tête (nom tel que saisi, lien vers HubSpot) et tableau de comparaison avec la fiche */
function ContactBlock({ contact: c, busy, act }: { contact: Contact; busy: boolean; act: (body: Action) => Promise<void> }) {
  const value = (field: Field, h: { value: string; raw: string }) => (field === "phone" ? show(field, h.value) : h.raw);
  return (
    <div className={`hubspot-box${c.linked ? " is-linked" : ""}`}>
      <div className="hubspot-title">
        <span className="hubspot-brand">HubSpot</span>
        <a href={c.url} target="_blank" rel="noreferrer" title="Ouvrir dans HubSpot">
          {contactName(c)} ↗
        </a>
        {c.linked ? <span className="pill hubspot-linked">lié</span> : <span className="pill hubspot-candidate">à confirmer</span>}
        {(c.jobTitle || c.company) && <span className="muted hubspot-meta">{[c.jobTitle, c.company].filter(Boolean).join(" · ")}</span>}
      </div>
      {c.linked && toPush(c) && <p className="hubspot-notice">La fiche HubSpot n'a pas les mêmes informations : la compléter ?</p>}
      {c.linked && !toPush(c) && toPull(c) && <p className="hubspot-notice">HubSpot a des informations absentes de la fiche : les reprendre ?</p>}
      <table className="hubspot-compare">
        <thead>
          <tr>
            <th />
            <th>CRM Agris</th>
            <th>HubSpot</th>
          </tr>
        </thead>
        <tbody>
          {FIELDS.filter(([field], i) => i < 4 || c.comparison[field].status !== "empty").map(([field, label], i) => {
            const cmp = c.comparison[field];
            const canPush = cmp.status === "crm_only" || cmp.status === "different";
            return (
              <tr key={field} className={`status-${cmp.status}${i === 4 ? " hubspot-address-start" : ""}`}>
                <th scope="row">{label}</th>
                <td>
                  {show(field, cmp.crm) ?? <span className="muted">—</span>}
                  {canPush && (
                    <button type="button" className="link-button" disabled={busy} title="Écrire cette valeur dans la fiche HubSpot" onClick={() => act({ contactId: c.id, push: [field] })}>
                      Envoyer →
                    </button>
                  )}
                </td>
                <td>
                  {cmp.hubspot.length === 0 && <span className="muted">—</span>}
                  {cmp.hubspot.map((h) => (
                    <div key={h.property}>
                      {h.value === cmp.crm ? (
                        <span className="hubspot-same" title="Identique dans les deux fiches">
                          ✓ {value(field, h)}
                        </span>
                      ) : (
                        <>
                          <span>{value(field, h)}</span>
                          <button
                            type="button"
                            className="link-button"
                            disabled={busy}
                            title={isAddressField(field) ? "Reprendre l'adresse de HubSpot (rue, code postal, commune, pays)" : "Mettre cette valeur dans la fiche du CRM"}
                            onClick={() => act({ contactId: c.id, pull: { [field]: h.property } })}
                          >
                            ← Reprendre
                          </button>
                        </>
                      )}
                      {SOURCE_LABELS[h.property] && cmp.hubspot.length > 1 && <small className="muted"> {SOURCE_LABELS[h.property]}</small>}
                    </div>
                  ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!c.linked && (
        <div className="hubspot-actions">
          <button type="button" className="secondary small" disabled={busy} onClick={() => act({ contactId: c.id })}>
            C'est bien cette personne : lier
          </button>
        </div>
      )}
    </div>
  );
}
