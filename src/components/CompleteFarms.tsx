/**
 * Page « À compléter » : les fermes auxquelles il manque des informations, en tableau.
 * On saisit directement dans les cases (Tab pour passer à la suivante), puis un seul bouton
 * Enregistrer (ou Ctrl+S) envoie toutes les fiches modifiées.
 */
import { useCallback, useEffect, useState } from "react";
import type { listFarmsToComplete } from "@/lib/complete";
import { formatPhone } from "@/lib/normalize";
import { api, Autocomplete } from "./inputs";
import { fullName, searchJson } from "./shared";

type Page = Awaited<ReturnType<typeof listFarmsToComplete>>;
type Row = Page["items"][number];
type Geo = { label: string; address: string; postalCode: string; city: string; inseeCode: string; lat: number; lng: number; precision: string; reliable: boolean; warning?: string };
type NewContact = { firstName: string; lastName: string; phone: string; email: string };
type Draft = { geo?: Geo; phone?: string; email?: string; description?: string; verified?: boolean; newContact?: NewContact };

const CRITERIA = [
  ["address", "Adresse"],
  ["gps", "Point GPS"],
  ["phone", "Téléphone"],
  ["email", "Email"],
  ["contact", "Contact"],
  ["description", "Description"],
] as const;
type Criterion = (typeof CRITERIA)[number][0];

const emptyContact: NewContact = { firstName: "", lastName: "", phone: "", email: "" };
const isFilled = (d: Draft) =>
  Boolean(d.geo || d.phone?.trim() || d.email?.trim() || d.description?.trim() || d.verified || d.newContact?.lastName.trim());

/** Ce qui sera envoyé pour une ligne : téléphone et email vont au premier contact s'il y en a un, sinon à la ferme */
function toPayload(row: Row, d: Draft) {
  const farm: Record<string, unknown> = {};
  const contact: { id: number; phone?: string; email?: string } | null = row.contacts[0] ? { id: row.contacts[0].id } : null;
  if (d.geo) {
    Object.assign(farm, { address: d.geo.precision === "commune" ? "" : d.geo.address, postalCode: d.geo.postalCode, city: d.geo.city, inseeCode: d.geo.inseeCode });
    if (d.geo.reliable) Object.assign(farm, { lat: d.geo.lat, lng: d.geo.lng });
  }
  for (const key of ["phone", "email"] as const) {
    const v = d[key]?.trim();
    if (v) contact ? (contact[key] = v) : (farm[key] = v);
  }
  if (d.description?.trim()) farm.description = d.description.trim();
  if (d.verified) farm.reviewNote = "";
  const nc = d.newContact;
  return {
    farmId: row.id,
    farm,
    contacts: contact && (contact.phone || contact.email) ? [contact] : [],
    newContact: nc?.lastName.trim() ? Object.fromEntries(Object.entries(nc).filter(([, v]) => v.trim() !== "")) : undefined,
  };
}

export default function CompleteFarms() {
  const [missing, setMissing] = useState<Criterion[]>(["address", "phone", "email", "contact"]);
  const [toReview, setToReview] = useState(false);
  const [q, setQ] = useState("");
  const [page, setPage] = useState<Page | null>(null);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const p = new URLSearchParams({ limit: "100" });
    missing.forEach((m) => p.append("missing", m));
    if (missing.length > 1) p.set("missingAny", "1");
    if (toReview) p.set("toReview", "1");
    if (q) p.set("q", q);
    setPage(await searchJson<Page>(`/api/farms/complete?${p}`));
  }, [missing, toReview, q]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  const dirty = Object.entries(drafts).filter(([, d]) => isFilled(d));

  // Avertit avant de quitter la page avec des saisies non enregistrées
  useEffect(() => {
    if (!dirty.length) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty.length]);

  async function save() {
    if (!page || !dirty.length || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      const rows = dirty.map(([id, d]) => toPayload(page.items.find((r) => r.id === Number(id))!, d)).filter(Boolean);
      const res = await api<{ saved: number; errors: { farmId: number; message: string }[] }>("/api/farms/complete", "POST", { rows });
      const failed = new Set(res.errors.map((e) => e.farmId));
      setErrors(Object.fromEntries(res.errors.map((e) => [e.farmId, e.message])));
      setDrafts((all) => Object.fromEntries(Object.entries(all).filter(([id]) => failed.has(Number(id)))));
      setMessage(`${res.saved} fiche${res.saved > 1 ? "s" : ""} enregistrée${res.saved > 1 ? "s" : ""}${res.errors.length ? `, ${res.errors.length} en erreur` : ""}.`);
      await load();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  // Ctrl+S (ou Cmd+S) enregistre
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        save();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  const set = (id: number, patch: Partial<Draft>) => setDrafts((all) => ({ ...all, [id]: { ...all[id], ...patch } }));
  const toggle = (c: Criterion) => setMissing((m) => (m.includes(c) ? m.filter((x) => x !== c) : [...m, c]));
  const show = (c: Criterion) => missing.includes(c);

  return (
    <div>
      <div className="inline-form">
        <span className="muted">Il manque :</span>
        {CRITERIA.map(([c, label]) => (
          <span key={c} className={`tag ${show(c) ? "active" : ""}`} onClick={() => toggle(c)}>
            {label}
          </span>
        ))}
        <span className={`tag ${toReview ? "active" : ""}`} onClick={() => setToReview(!toReview)}>
          À vérifier
        </span>
        <input type="search" placeholder="Filtrer (ferme, commune…)" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 260 }} />
      </div>

      <div className="save-bar">
        <strong style={{ flex: 1 }}>
          {page ? `${page.total} ferme${page.total > 1 ? "s" : ""}${page.total > page.items.length ? ` (100 premières affichées)` : ""}` : "Chargement…"}
        </strong>
        {message && <span className="muted">{message}</span>}
        <button type="button" disabled={!dirty.length || saving} onClick={save} title="Ctrl+S">
          {saving ? "Enregistrement…" : `Enregistrer${dirty.length ? ` (${dirty.length})` : ""}`}
        </button>
      </div>

      <table className="complete">
        <thead>
          <tr>
            <th>Ferme</th>
            {(show("address") || show("gps")) && <th>Adresse</th>}
            {show("phone") && <th>Téléphone</th>}
            {show("email") && <th>Email</th>}
            {show("contact") && <th>Contact</th>}
            {show("description") && <th>Description</th>}
            {toReview && <th>À vérifier</th>}
          </tr>
        </thead>
        <tbody>
          {page?.items.map((row) => {
            const d = drafts[row.id] ?? {};
            const phones = [row.phone, ...row.contacts.map((c) => c.phone)].filter(Boolean) as string[];
            const emails = [row.email, ...row.contacts.map((c) => c.email)].filter(Boolean) as string[];
            const target = row.contacts[0] ? fullName(row.contacts[0]) : "ferme";
            const nc = d.newContact ?? emptyContact;
            return (
              <tr key={row.id} className={isFilled(d) ? "dirty" : ""}>
                <td>
                  <a href={`/fermes/${row.id}`} target="_blank" rel="noopener">
                    {row.name}
                  </a>
                  <div className="muted">
                    {[row.city, row.department && `(${row.department})`].filter(Boolean).join(" ")}
                    {row.contacts.length > 0 && ` · ${row.contacts.map(fullName).join(", ")}`}
                  </div>
                  {errors[row.id] && <div className="error">{errors[row.id]}</div>}
                </td>
                {(show("address") || show("gps")) && (
                  <td>
                    {d.geo ? (
                      <span>
                        {d.geo.label} <span className="muted">— {d.geo.precision}</span>
                        {!d.geo.reliable && <span className="badge-review"> ⚠ point non retenu</span>}{" "}
                        <button type="button" className="chip-remove" onClick={() => set(row.id, { geo: undefined })}>
                          ×
                        </button>
                      </span>
                    ) : row.address && row.lat != null ? (
                      <span className="muted">{[row.address, row.postalCode, row.city].filter(Boolean).join(" ")}</span>
                    ) : (
                      <>
                        {(row.address || row.city) && (
                          <div className="muted">
                            {[row.address, row.postalCode, row.city].filter(Boolean).join(" ")}
                            {row.lat == null && " · sans GPS"}
                          </div>
                        )}
                        <Autocomplete<Geo>
                          placeholder="Rechercher l'adresse…"
                          minChars={5}
                          search={(s) => searchJson(`/api/geocode?q=${encodeURIComponent(s)}`)}
                          label={(g) => `${g.label} — ${g.precision}${g.reliable ? "" : " ⚠ douteux"}`}
                          onPick={(g) => set(row.id, { geo: g })}
                        />
                      </>
                    )}
                  </td>
                )}
                {show("phone") && (
                  <td>
                    {phones.length ? (
                      <span className="muted">{phones.map((p) => formatPhone(p)).join(", ")}</span>
                    ) : (
                      <input type="tel" placeholder={`→ ${target}`} value={d.phone ?? ""} onChange={(e) => set(row.id, { phone: e.target.value })} />
                    )}
                  </td>
                )}
                {show("email") && (
                  <td>
                    {emails.length ? (
                      <span className="muted">{emails.join(", ")}</span>
                    ) : (
                      <input type="email" placeholder={`→ ${target}`} value={d.email ?? ""} onChange={(e) => set(row.id, { email: e.target.value })} />
                    )}
                  </td>
                )}
                {show("contact") && (
                  <td>
                    {row.contacts.length ? (
                      <span className="muted">{row.contacts.map(fullName).join(", ")}</span>
                    ) : (
                      <div className="contact-inputs">
                        <input placeholder="Prénom" value={nc.firstName} onChange={(e) => set(row.id, { newContact: { ...nc, firstName: e.target.value } })} />
                        <input placeholder="Nom" value={nc.lastName} onChange={(e) => set(row.id, { newContact: { ...nc, lastName: e.target.value } })} />
                        <input type="tel" placeholder="Tél." value={nc.phone} onChange={(e) => set(row.id, { newContact: { ...nc, phone: e.target.value } })} />
                        <input type="email" placeholder="Email" value={nc.email} onChange={(e) => set(row.id, { newContact: { ...nc, email: e.target.value } })} />
                      </div>
                    )}
                  </td>
                )}
                {show("description") && (
                  <td>
                    {row.description ? (
                      <span className="muted">{row.description.slice(0, 120)}</span>
                    ) : (
                      <textarea rows={2} placeholder="Mini description" value={d.description ?? ""} onChange={(e) => set(row.id, { description: e.target.value })} />
                    )}
                  </td>
                )}
                {toReview && (
                  <td>
                    {row.reviewNote && <div>{row.reviewNote}</div>}
                    {row.reviewNote && (
                      <label>
                        <input type="checkbox" checked={!!d.verified} onChange={(e) => set(row.id, { verified: e.target.checked })} /> Vérifiée
                      </label>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
          {page && page.items.length === 0 && (
            <tr>
              <td colSpan={7} className="muted">
                Rien à compléter pour ces critères.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
