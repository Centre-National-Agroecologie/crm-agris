import { useEffect, useState } from "react";

/**
 * Création rapide d'une fiche ferme : tout tient sur un écran, tout est autocomplété,
 * la touche Entrée dans un champ de tags ajoute le tag (existant ou nouveau).
 */

type TagValue = number | { category: string; name: string };
type TagOption = { id: number; name: string };
type Contact = { firstName: string; lastName: string; phone: string; email: string };
type PersonOption = { id: number; firstName: string | null; lastName: string; email: string | null; phone: string | null };
type Geo = { label: string; address: string; postalCode: string; city: string; inseeCode: string; lat: number; lng: number };

const TAG_FIELDS = [
  ["atelier", "Ateliers (OTEX)"],
  ["culture", "Cultures"],
  ["elevage", "Élevages"],
  ["levier", "Caractéristiques et leviers"],
  ["materiel", "Parc matériel"],
  ["sol", "Sol"],
] as const;

function useSuggest<T>(url: (q: string) => string | null, q: string) {
  const [options, setOptions] = useState<T[]>([]);
  useEffect(() => {
    const u = url(q);
    if (!u) return setOptions([]);
    const t = setTimeout(() => fetch(u).then((r) => r.json()).then(setOptions).catch(() => setOptions([])), 200);
    return () => clearTimeout(t);
  }, [q]);
  return options;
}

function TagInput({ category, label, value, onChange }: { category: string; label: string; value: { key: string; label: string; tag: TagValue }[]; onChange: (v: typeof value) => void }) {
  const [q, setQ] = useState("");
  const options = useSuggest<TagOption>((s) => `/api/tags?category=${category}&q=${encodeURIComponent(s)}`, q);
  const add = (tag: TagValue, name: string) => {
    if (!value.some((v) => v.label.toLowerCase() === name.toLowerCase())) onChange([...value, { key: `${category}:${name}`, label: name, tag }]);
    setQ("");
  };
  return (
    <div>
      <label>{label}</label>
      <div>
        {value.map((v) => (
          <span key={v.key} className="tag active" onClick={() => onChange(value.filter((x) => x.key !== v.key))}>
            {v.label} ×
          </span>
        ))}
      </div>
      <input
        list={`tags-${category}`}
        value={q}
        placeholder="Tapez puis Entrée"
        onChange={(e) => {
          const match = options.find((o) => o.name === e.target.value);
          match ? add(match.id, match.name) : setQ(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && q.trim()) {
            e.preventDefault();
            const match = options.find((o) => o.name.toLowerCase() === q.trim().toLowerCase());
            match ? add(match.id, match.name) : add({ category, name: q.trim() }, q.trim());
          }
        }}
      />
      <datalist id={`tags-${category}`}>{options.map((o) => <option key={o.id} value={o.name} />)}</datalist>
    </div>
  );
}

const emptyContact = (): Contact => ({ firstName: "", lastName: "", phone: "", email: "" });

/** `initialSource` : personne pré-remplie comme source (ex. depuis la fiche d'un conseiller) */
export default function QuickFarmForm({ initialSource = null }: { initialSource?: PersonOption | null }) {
  const [name, setName] = useState("");
  const [contacts, setContacts] = useState<Contact[]>([emptyContact()]);
  const [addressQ, setAddressQ] = useState("");
  const [geo, setGeo] = useState<Geo | null>(null);
  const geoOptions = useSuggest<Geo>((s) => (s.length >= 5 && s !== geo?.label ? `/api/geocode?q=${encodeURIComponent(s)}` : null), addressQ);
  const [sourceQ, setSourceQ] = useState("");
  const [source, setSource] = useState<PersonOption | null>(initialSource);
  const [newSource, setNewSource] = useState({ phone: "", email: "" });
  const personOptions = useSuggest<PersonOption>((s) => (s.length >= 2 && !source ? `/api/persons?q=${encodeURIComponent(s)}` : null), sourceQ);
  const [sourceNote, setSourceNote] = useState("");
  const [description, setDescription] = useState("");
  const [sizeHa, setSizeHa] = useState("");
  const [uth, setUth] = useState("");
  const [tagValues, setTagValues] = useState<Record<string, { key: string; label: string; tag: TagValue }[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const personLabel = (p: PersonOption) => [p.firstName, p.lastName].filter(Boolean).join(" ") + (p.email ? ` (${p.email})` : "");

  async function submit(e: { preventDefault(): void }) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const [sourceFirst, ...sourceLast] = sourceQ.trim().split(" ");
    const body = {
      name,
      description: description || undefined,
      address: geo?.address ?? (addressQ || undefined),
      postalCode: geo?.postalCode,
      city: geo?.city,
      inseeCode: geo?.inseeCode,
      lat: geo?.lat,
      lng: geo?.lng,
      sizeHa: sizeHa ? Number(sizeHa.replace(",", ".")) : undefined,
      uth: uth ? Number(uth.replace(",", ".")) : undefined,
      contacts: contacts.filter((c) => c.lastName.trim()),
      source: source
        ? { id: source.id, lastName: source.lastName }
        : sourceQ.trim()
          ? { firstName: sourceLast.length ? sourceFirst : undefined, lastName: sourceLast.length ? sourceLast.join(" ") : sourceFirst!, ...newSource }
          : undefined,
      sourceNote: sourceNote || undefined,
      tags: Object.values(tagValues).flat().map((v) => v.tag),
    };
    const res = await fetch("/api/farms", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) return setError(data.issues?.map((i: { message: string }) => i.message).join(", ") ?? data.error);
    window.location.href = `/fermes/${data.id}`;
  }

  return (
    <form onSubmit={submit} className="card" style={{ display: "grid", gap: "1rem" }}>
      <div>
        <label>Nom de la ferme *</label>
        <input autoFocus required value={name} onChange={(e) => setName(e.target.value)} />
      </div>

      <fieldset>
        <legend>Contacts</legend>
        {contacts.map((c, i) => (
          <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr auto", gap: "0.5rem", marginBottom: "0.5rem" }}>
            {(["firstName", "lastName", "phone", "email"] as const).map((k) => (
              <input
                key={k}
                placeholder={{ firstName: "Prénom", lastName: "Nom", phone: "Téléphone", email: "Email" }[k]}
                type={k === "email" ? "email" : k === "phone" ? "tel" : "text"}
                value={c[k]}
                onChange={(e) => setContacts(contacts.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))}
              />
            ))}
            <button type="button" className="secondary" onClick={() => setContacts(contacts.length > 1 ? contacts.filter((_, j) => j !== i) : [emptyContact()])}>×</button>
          </div>
        ))}
        <button type="button" className="secondary" onClick={() => setContacts([...contacts, emptyContact()])}>+ Contact</button>
      </fieldset>

      <div>
        <label>Adresse {geo && <span>✓ {geo.lat.toFixed(4)}, {geo.lng.toFixed(4)}</span>}</label>
        <input
          list="geo-options"
          value={addressQ}
          onChange={(e) => {
            const match = geoOptions.find((g) => g.label === e.target.value);
            setGeo(match ?? null);
            setAddressQ(e.target.value);
          }}
        />
        <datalist id="geo-options">{geoOptions.map((g) => <option key={g.label} value={g.label} />)}</datalist>
      </div>

      <fieldset>
        <legend>Grâce à qui on a eu cette fiche</legend>
        <input
          list="person-options"
          placeholder="Nom du contact (conseiller…)"
          value={source ? personLabel(source) : sourceQ}
          onChange={(e) => {
            const match = personOptions.find((p) => personLabel(p) === e.target.value);
            setSource(match ?? null);
            setSourceQ(e.target.value);
          }}
        />
        <datalist id="person-options">{personOptions.map((p) => <option key={p.id} value={personLabel(p)} />)}</datalist>
        {!source && sourceQ.trim().length > 1 && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem", marginTop: "0.5rem" }}>
            <input placeholder="Téléphone du contact" type="tel" value={newSource.phone} onChange={(e) => setNewSource({ ...newSource, phone: e.target.value })} />
            <input placeholder="Email du contact" type="email" value={newSource.email} onChange={(e) => setNewSource({ ...newSource, email: e.target.value })} />
          </div>
        )}
        <label style={{ marginTop: "0.5rem" }}>D'où vient l'info ? (stocké dans l'historique)</label>
        <textarea rows={2} value={sourceNote} onChange={(e) => setSourceNote(e.target.value)} />
      </fieldset>

      <div>
        <label>Mini description</label>
        <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="grid">
        <div><label>Taille (ha)</label><input inputMode="decimal" value={sizeHa} onChange={(e) => setSizeHa(e.target.value)} /></div>
        <div><label>UTH</label><input inputMode="decimal" value={uth} onChange={(e) => setUth(e.target.value)} /></div>
      </div>
      <div className="grid">
        {TAG_FIELDS.map(([cat, label]) => (
          <TagInput key={cat} category={cat} label={label} value={tagValues[cat] ?? []} onChange={(v) => setTagValues({ ...tagValues, [cat]: v })} />
        ))}
      </div>

      {error && <p className="error">{error}</p>}
      <div><button type="submit" disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer la ferme"}</button></div>
    </form>
  );
}
