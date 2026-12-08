/**
 * Dédoublonnage des fermes : pour chaque paire candidate, comparaison champ par champ (clic sur la valeur à garder),
 * puis fusion (contacts, tags, liens, projets et historique sont réunis) ou « fermes distinctes » (mémorisé).
 */
import { useEffect, useState } from "react";
import type { listDuplicateCandidates } from "@/lib/dedup";
import { formatPhone } from "@/lib/normalize";
import { api } from "./inputs";
import { fullName, searchJson } from "./shared";

type Data = Awaited<ReturnType<typeof listDuplicateCandidates>>;
type Pair = Data["pairs"][number];
type FarmDetail = Pair["a"];
type Side = "a" | "b";

const REASONS: Record<string, string> = { phone: "même téléphone", email: "même email", name: "même nom", similar_name: "nom presque identique", contact: "même agriculteur", gps: "même lieu (< 150 m)" };

/** Champs comparés ; `fields` = champs fusionnables couverts par la ligne (lat et lng vont ensemble) */
const ROWS: { label: string; fields: (keyof FarmDetail)[]; show?: (f: FarmDetail) => string }[] = [
  { label: "Nom", fields: ["name"] },
  { label: "Description", fields: ["description"] },
  { label: "Adresse", fields: ["address"] },
  { label: "Code postal", fields: ["postalCode"] },
  { label: "Commune", fields: ["city"] },
  { label: "Département", fields: ["department"] },
  { label: "Code INSEE", fields: ["inseeCode"] },
  { label: "Point GPS", fields: ["lat", "lng"], show: (f) => (f.lat != null ? `${f.lat}, ${f.lng}` : "") },
  { label: "Surface (ha)", fields: ["sizeHa"] },
  { label: "UTH", fields: ["uth"] },
  { label: "Parc matériel", fields: ["equipment"] },
  { label: "Particularités", fields: ["particularities"] },
  { label: "Email de la ferme", fields: ["email"] },
  { label: "Téléphone de la ferme", fields: ["phone"], show: (f) => formatPhone(f.phone) },
  { label: "À vérifier", fields: ["reviewNote"] },
  { label: "Procédure de contact", fields: ["contactProcedure"] },
  { label: "Statut", fields: ["status", "statusReason"], show: (f) => (f.status === "active" ? "actif" : `ne plus solliciter${f.statusReason ? ` (${f.statusReason})` : ""}`) },
];

const display = (row: (typeof ROWS)[number], f: FarmDetail) => (row.show ? row.show(f) : String(f[row.fields[0]!] ?? ""));

function PairCard({ pair, onDone }: { pair: Pair; onDone: (message?: { text: string; href: string }) => Promise<void> }) {
  // Par défaut on garde la fiche la plus riche en historique (à égalité, la plus ancienne)
  const [keep, setKeep] = useState<Side>(pair.b.eventCount > pair.a.eventCount ? "b" : "a");
  const [picked, setPicked] = useState<Record<string, Side>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const farm = { a: pair.a, b: pair.b };
  const other: Side = keep === "a" ? "b" : "a";

  const differing = ROWS.filter((r) => display(r, pair.a) !== display(r, pair.b));
  // Valeur retenue : choix explicite, sinon celle de la fiche conservée, sinon l'autre si la conservée est vide
  const chosen = (r: (typeof ROWS)[number]): Side => picked[r.label] ?? (display(r, farm[keep]) === "" ? other : keep);

  async function decide(body: Record<string, unknown>, message?: { text: string; href: string }) {
    setBusy(true);
    setError(null);
    try {
      await api("/api/duplicates", "POST", body);
      await onDone(message);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  function merge() {
    const choices: Record<string, "keep" | "other"> = {};
    for (const r of differing) for (const f of r.fields) choices[f] = chosen(r) === keep ? "keep" : "other";
    if (!confirm(`Fusionner « ${farm[other].name} » dans « ${farm[keep].name} » ?`)) return;
    return decide(
      { action: "merge", keepId: farm[keep].id, removeId: farm[other].id, choices },
      { text: `« ${farm[other].name} » a été fusionnée dans « ${farm[keep].name} ».`, href: `/fermes/${farm[keep].id}` },
    );
  }

  const head = (s: Side) => (
    <th key={s} className={keep === s ? "kept" : ""}>
      <label>
        <input type="radio" checked={keep === s} onChange={() => setKeep(s)} /> Garder cette fiche
      </label>
      <div>
        <a href={`/fermes/${farm[s].id}`} target="_blank" rel="noopener">
          {farm[s].name}
        </a>{" "}
        <span className="muted">#{farm[s].id}</span>
      </div>
    </th>
  );

  return (
    <section className="card">
      <p>
        {pair.reasons.map((r) => (
          <span key={r} className="tag active">
            {REASONS[r] ?? r}
          </span>
        ))}
      </p>
      {error && <p className="error">{error}</p>}
      <table className="compare">
        <thead>
          <tr>
            <th />
            {head("a")}
            {head("b")}
          </tr>
        </thead>
        <tbody>
          {differing.map((r) => (
            <tr key={r.label}>
              <td className="muted">{r.label}</td>
              {(["a", "b"] as const).map((s) => (
                <td key={s} className={`pick ${chosen(r) === s ? "chosen" : ""}`} onClick={() => setPicked({ ...picked, [r.label]: s })} title="Cliquer pour garder cette valeur">
                  {display(r, farm[s]) || <span className="muted">—</span>}
                </td>
              ))}
            </tr>
          ))}
          <tr>
            <td className="muted">Contacts</td>
            {(["a", "b"] as const).map((s) => (
              <td key={s}>{farm[s].contacts.map((c) => fullName(c) + (c.email ? ` (${c.email})` : c.phone ? ` (${formatPhone(c.phone)})` : "")).join(", ") || <span className="muted">—</span>}</td>
            ))}
          </tr>
          <tr>
            <td className="muted">Tags</td>
            {(["a", "b"] as const).map((s) => (
              <td key={s}>{farm[s].tags.join(", ") || <span className="muted">—</span>}</td>
            ))}
          </tr>
          <tr>
            <td className="muted">Historique</td>
            {(["a", "b"] as const).map((s) => (
              <td key={s}>{farm[s].eventCount} événement(s)</td>
            ))}
          </tr>
        </tbody>
      </table>
      <p className="muted">
        {ROWS.length - differing.length} champ(s) identique(s) masqué(s). Contacts, personnes relais, tags, structures, liens, projets et historique des deux fiches
        sont réunis. Un agriculteur présent sur les deux fiches (même nom et prénom, sans email ni téléphone différents) n'aura plus qu'une fiche.
      </p>
      <div className="inline-form">
        <button type="button" disabled={busy} onClick={merge}>
          Fusionner dans « {farm[keep].name} »
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={() => decide({ action: "dismiss", farmIds: [pair.a.id, pair.b.id] })}>
          Ce sont deux fermes différentes
        </button>
      </div>
    </section>
  );
}

export default function Duplicates() {
  const [data, setData] = useState<Data | null>(null);
  const [done, setDone] = useState<{ text: string; href: string } | null>(null);
  const load = async (message?: { text: string; href: string }) => {
    setData(await searchJson<Data>("/api/duplicates"));
    setDone(message ?? null);
  };
  useEffect(() => {
    load();
  }, []);

  if (!data) return <p className="muted">Recherche des doublons…</p>;
  const notice = done && (
    <p className="notice">
      {done.text} <a href={done.href}>Voir la fiche</a>
    </p>
  );
  if (!data.pairs.length)
    return (
      <>
        {notice}
        <p>Aucun doublon probable. 🎉</p>
      </>
    );
  return (
    <>
      {notice}
      <p>
        <strong>{data.total}</strong> paire{data.total > 1 ? "s" : ""} de fermes à examiner
        {data.total > data.pairs.length && ` (${data.pairs.length} affichées)`}.
      </p>
      {data.pairs.map((p) => (
        <PairCard key={`${p.a.id}-${p.b.id}`} pair={p} onDone={load} />
      ))}
    </>
  );
}
