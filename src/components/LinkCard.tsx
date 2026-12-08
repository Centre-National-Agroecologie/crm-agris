/**
 * Lien présenté en carte (aperçu OpenGraph) : illustration, titre, début de description, domaine avec favicon.
 * Sans aperçu (page inaccessible), la carte affiche l'URL.
 */
import { useState } from "react";
import { displayDomain } from "@/lib/link-rules";
import { Icon } from "./shared";

export type LinkData = {
  id: number;
  url: string;
  label: string | null;
  kind: string;
  title: string | null;
  description: string | null;
  imageUrl: string | null;
  siteName: string | null;
  faviconUrl: string | null;
};

export function LinkCard({ link: l, onRemove }: { link: LinkData; onRemove: () => void }) {
  const [imageOk, setImageOk] = useState(true);
  const [faviconOk, setFaviconOk] = useState(true);
  const domain = displayDomain(l.url);
  // Sans illustration (page de profil…) : carte compacte, icône à gauche
  const hasImage = Boolean(l.imageUrl && imageOk);
  return (
    <article className={hasImage ? "link-card" : "link-card compact"}>
      {hasImage ? (
        <img className="link-image" src={l.imageUrl!} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImageOk(false)} />
      ) : (
        <div className="link-image placeholder" aria-hidden="true">
          <Icon name={l.kind === "video" ? "play" : "link"} />
        </div>
      )}
      <div className="link-body">
        <a className="link-title" href={l.url} target="_blank" rel="noopener noreferrer">
          {l.title ?? l.label ?? l.url}
        </a>
        {l.description && <p className="link-desc">{l.description}</p>}
        <span className="link-domain">
          {l.faviconUrl && faviconOk && <img src={l.faviconUrl} alt="" width={16} height={16} referrerPolicy="no-referrer" onError={() => setFaviconOk(false)} />}
          {l.siteName && l.siteName.toLowerCase() !== domain.split(".")[0] ? `${l.siteName} · ${domain}` : domain}
        </span>
      </div>
      <button type="button" className="link-remove" title="Supprimer le lien" aria-label="Supprimer le lien" onClick={onRemove}>
        <Icon name="trash" />
      </button>
    </article>
  );
}

/**
 * Liste de liens en cartes + champ d'ajout (seule l'URL est demandée : titre, illustration et type sont lus sur la page).
 * `withLabel` : champ « titre » facultatif, utile pour les liens Google Drive dont la page privée ne donne pas de titre.
 */
export function LinksEditor({ links, onAdd, onRemove, placeholder = "Coller un lien (Triple Performance, vidéo, site…)", withLabel = false }: {
  links: LinkData[];
  onAdd: (url: string, label?: string) => Promise<unknown>;
  onRemove: (id: number) => void;
  placeholder?: string;
  withLabel?: boolean;
}) {
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [adding, setAdding] = useState(false);
  return (
    <>
      {links.length > 0 && (
        <div className="link-grid">
          {links.map((l) => (
            <LinkCard key={l.id} link={l} onRemove={() => onRemove(l.id)} />
          ))}
        </div>
      )}
      <form
        className="inline-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setAdding(true);
          try {
            await onAdd(url.trim(), label.trim() || undefined);
            setUrl("");
            setLabel("");
          } finally {
            setAdding(false);
          }
        }}
      >
        <input type="url" required placeholder={placeholder} value={url} onChange={(e) => setUrl(e.target.value)} />
        {withLabel && <input type="text" placeholder="Titre (facultatif)" value={label} onChange={(e) => setLabel(e.target.value)} />}
        <button type="submit" disabled={adding}>
          {adding ? "Lecture de la page…" : "Ajouter le lien"}
        </button>
      </form>
    </>
  );
}

/**
 * Illustration de la fiche : image OpenGraph du premier lien qui en a une (page Triple Performance, site,
 * vidéo…), affichée en haut à droite de l'en-tête (masquée sur mobile). Clic : ouvre le lien.
 */
export function SheetPhoto({ links }: { links: Pick<LinkData, "url" | "imageUrl" | "title">[] }) {
  const candidates = links.filter((l) => l.imageUrl);
  const [failed, setFailed] = useState<string[]>([]);
  const link = candidates.find((l) => !failed.includes(l.imageUrl!));
  if (!link) return null;
  return (
    <a className="sheet-photo" href={link.url} target="_blank" rel="noopener noreferrer" title={link.title ?? link.url}>
      <img src={link.imageUrl!} alt="" referrerPolicy="no-referrer" onError={() => setFailed([...failed, link.imageUrl!])} />
    </a>
  );
}
