/**
 * Recherche globale de l'en-tête : résultats groupés (fermes, personnes, structures, projets) au fil de la frappe.
 * Flèches + Entrée pour ouvrir un résultat ; Entrée sans sélection ouvre la page de résultats complète.
 * Raccourci « / » pour y placer le curseur depuis n'importe quelle page.
 */
import { useEffect, useRef, useState } from "react";
import type { globalSearch } from "@/lib/search";
import { fullName } from "./shared";

type Results = Awaited<ReturnType<typeof globalSearch>>;
type Hit = { href: string; label: string; detail: string; group: string };

export function toHits(r: Results): Hit[] {
  return [
    ...r.farms.map((f) => ({
      group: "Fermes",
      href: `/fermes/${f.id}`,
      label: f.name,
      detail: [f.city, f.contacts.join(", "), f.status !== "active" ? "ne plus solliciter" : ""].filter(Boolean).join(" · "),
    })),
    ...r.persons.map((p) => ({
      group: "Personnes",
      href: `/personnes/${p.id}`,
      label: fullName(p),
      detail: [p.isAdvisor ? "personne relais" : "", p.email, p.farms.slice(0, 2).join(", "), p.status !== "active" ? "ne plus solliciter" : ""].filter(Boolean).join(" · "),
    })),
    ...r.structures.map((s) => ({ group: "Structures", href: `/structures/${s.id}`, label: s.name, detail: [s.city, `${s.personCount} pers. · ${s.farmCount} fermes`].filter(Boolean).join(" · ") })),
    ...r.projects.map((p) => ({ group: "Projets", href: `/projets/${p.id}`, label: p.name, detail: `${p.farmCount} fermes · ${p.personCount} pers.` })),
  ];
}

export default function GlobalSearch() {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (q.trim().length < 2) return setHits([]);
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}&limit=5`, { signal: ctrl.signal })
        .then((r) => r.json() as Promise<Results>)
        .then((r) => {
          setHits(toHits(r));
          setActive(-1);
        })
        .catch(() => {});
    }, 150);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) && !t.isContentEditable) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  return (
    <form
      className="global-search"
      action="/recherche"
      onSubmit={(e) => {
        if (active >= 0 && hits[active]) {
          e.preventDefault();
          location.href = hits[active].href;
        }
      }}
    >
      <input
        ref={input}
        name="q"
        type="search"
        autoComplete="off"
        placeholder="Rechercher partout… ( / )"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, hits.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, -1));
          } else if (e.key === "Escape") {
            setOpen(false);
            input.current?.blur();
          }
        }}
      />
      {open && q.trim().length >= 2 && (
        <ul className="autocomplete-list">
          {hits.map((h, i) => (
            <li key={h.href} className={i === active ? "active" : ""} onMouseDown={() => (location.href = h.href)}>
              {(i === 0 || hits[i - 1]!.group !== h.group) && <div className="group">{h.group}</div>}
              <strong>{h.label}</strong>
              {h.detail && <span className="muted"> — {h.detail}</span>}
            </li>
          ))}
          <li className={active === -1 ? "active" : ""} onMouseDown={() => (location.href = `/recherche?q=${encodeURIComponent(q)}`)}>
            {hits.length ? "Voir tous les résultats" : "Aucun résultat rapide — recherche complète"} pour « {q} »
          </li>
        </ul>
      )}
    </form>
  );
}
