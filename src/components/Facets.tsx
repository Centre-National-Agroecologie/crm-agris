/**
 * Facette de recherche : une ligne par valeur (case, libellé, compteur aligné à droite), valeurs cochées en tête,
 * liste repliée au-delà de `max` valeurs.
 * Une valeur cochée reste affichée (compteur 0) même si plus aucun résultat ne l'a, pour pouvoir la décocher :
 * la facette mémorise les libellés déjà vus. Les clés de `selected` jamais vues ici sont ignorées (plusieurs
 * facettes peuvent partager le même filtre, ex. les tags de chaque catégorie).
 */
import { useRef, useState } from "react";

export type FacetValue<K> = { key: K; label: string; count?: number };

export function FacetList<K extends string | number>({
  title,
  values,
  selected,
  onToggle,
  max = 8,
  compact = false,
}: {
  title: string;
  values: FacetValue<K>[];
  selected: K[];
  onToggle: (key: K) => void;
  max?: number;
  /** Valeurs courtes (codes département…) : pastilles sur plusieurs colonnes plutôt qu'une ligne chacune */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const seen = useRef(new Map<K, string>());
  for (const v of values) seen.current.set(v.key, v.label);
  const checked = selected.flatMap((k) => {
    const v = values.find((x) => x.key === k);
    if (v) return [v];
    const label = seen.current.get(k);
    return label == null ? [] : [{ key: k, label, count: 0 }];
  });
  const all = [...checked, ...values.filter((v) => !selected.includes(v.key))];
  if (!all.length) return null;
  const shown = open ? all : all.slice(0, Math.max(max, checked.length));
  const hidden = all.length - shown.length;

  return (
    <section className="facet">
      <h4>
        {title}
        {checked.length > 0 && (
          <button type="button" className="facet-clear" onClick={() => checked.forEach((v) => onToggle(v.key))}>
            effacer
          </button>
        )}
      </h4>
      <div className={compact ? "facet-values compact" : "facet-values"}>
        {shown.map((v) => {
          const active = selected.includes(v.key);
          return (
            <button type="button" key={String(v.key)} className={`facet-value${active ? " active" : ""}`} aria-pressed={active} title={v.label} onClick={() => onToggle(v.key)}>
              <span className="facet-label">{v.label}</span>
              {v.count != null && <span className="facet-count">{v.count}</span>}
            </button>
          );
        })}
      </div>
      {(hidden > 0 || open) && all.length > max && (
        <button type="button" className="facet-more" onClick={() => setOpen(!open)}>
          {open ? "Réduire" : `+ ${hidden} autre${hidden > 1 ? "s" : ""}`}
        </button>
      )}
    </section>
  );
}
