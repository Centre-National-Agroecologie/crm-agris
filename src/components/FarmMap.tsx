import { useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import type { BBox } from "@/lib/bbox";
import { framingPoints, METROPOLITAN_FRANCE as FR } from "@/lib/geo-rules";

type Point = { id: number; name: string; lat: number | null; lng: number | null; href?: string; color?: string };
type Leaflet = typeof import("leaflet");

/** Couleur de point : une variable CSS (`var(--cna-yellow)`) est résolue, SVG ne la lirait pas dans un attribut */
const cssColor = (c: string | undefined) => {
  const v = c?.match(/^var\((--[\w-]+)\)$/)?.[1];
  return v ? getComputedStyle(document.documentElement).getPropertyValue(v).trim() || undefined : c;
};

/** Vue par défaut : France métropolitaine entière */
const showFrance = (m: import("leaflet").Map) => m.fitBounds([[FR.south, FR.west], [FR.north, FR.east]], { animate: false });

/**
 * Carte de points (fermes par défaut, ou tout point avec `href`) — Leaflet + OpenStreetMap.
 * Cadrage par défaut sur les points de France métropolitaine (les fermes étrangères ne dézooment pas la carte),
 * sur tous les points s'il n'y en a aucun en France ; ce cadrage n'active pas la recherche par la carte.
 *
 * Recherche par la carte (si `onAreaChange` est fourni) : quand l'utilisateur zoome ou déplace la carte, la zone
 * affichée devient un critère de recherche (`area`). Un bandeau sur la carte le signale ; le fermer annule ce critère
 * et recadre la carte sur tous les points.
 * `highlight` : id du point à mettre en évidence (survol d'un résultat dans la liste).
 */
export default function FarmMap({
  farms,
  height = 600,
  area = null,
  onAreaChange,
  highlight = null,
}: {
  farms: Point[];
  height?: number | string;
  area?: BBox | null;
  onAreaChange?: (area: BBox | null) => void;
  highlight?: number | null;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<{ L: Leaflet; map: import("leaflet").Map; markers: import("leaflet").LayerGroup } | null>(null);
  // Vrai pendant un déplacement fait par le code (cadrage, ouverture de popup) : à ne pas prendre pour un geste
  const programmatic = useRef(false);
  const ignoreMovesUntil = useRef(0);
  // Cadrage sur les points (ou la zone choisie) : rappelé quand la carte réapparaît
  const refit = useRef<() => void>(() => {});
  const markerById = useRef(new Map<number, import("leaflet").CircleMarker>());
  const onAreaChangeRef = useRef(onAreaChange);
  onAreaChangeRef.current = onAreaChange;
  const areaRef = useRef(area);
  areaRef.current = area;

  // Création unique de la carte (elle n'est plus recréée à chaque changement de résultats : on garde le zoom)
  useEffect(() => {
    let m: import("leaflet").Map | undefined;
    let resize: ResizeObserver | undefined;
    let cancelled = false;
    (async () => {
      const L = await import("leaflet"); // Leaflet a besoin de `window` : import côté client uniquement
      if (cancelled || !container.current) return;
      m = L.map(container.current);
      programmatic.current = true;
      const a = areaRef.current;
      if (a) m.fitBounds([[a.south, a.west], [a.north, a.east]], { animate: false });
      else showFrance(m);
      programmatic.current = false;
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "© contributeurs OpenStreetMap",
        maxZoom: 18,
      }).addTo(m);
      m.on("autopanstart", () => (programmatic.current = true));
      m.on("moveend", () => {
        if (programmatic.current) {
          programmatic.current = false;
          return;
        }
        // Carte masquée (écran étroit) ou tout juste redimensionnée : déplacement automatique
        if (!container.current?.offsetWidth || Date.now() < ignoreMovesUntil.current) return;
        const b = m!.getBounds();
        onAreaChangeRef.current?.({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() });
      });
      setMap({ L, map: m, markers: L.layerGroup().addTo(m) });
      // Carte masquée puis réaffichée (fenêtre agrandie) : Leaflet doit recalculer sa taille,
      // sans que ce recadrage soit pris pour un geste de l'utilisateur
      let wasHidden = !container.current.offsetWidth;
      resize = new ResizeObserver(() => {
        const hidden = !container.current?.offsetWidth;
        if (!hidden) {
          // Les événements de déplacement qui suivent un redimensionnement ne sont pas des gestes
          ignoreMovesUntil.current = Date.now() + 500;
          m!.invalidateSize({ animate: false, pan: false });
          if (wasHidden) refit.current(); // cadrage fait quand la carte était masquée : à refaire
        }
        wasHidden = hidden;
      });
      resize.observe(container.current);
    })();
    return () => {
      cancelled = true;
      resize?.disconnect();
      m?.remove();
    };
  }, []);

  // Seul le passage de `area` à null (réinitialisation) recadre, pas chaque déplacement de la zone
  const hasArea = area != null;
  // Points : remplacés à chaque changement ; cadrage sur les points sauf si l'utilisateur a choisi sa zone
  useEffect(() => {
    if (!map) return;
    const { L, map: m, markers } = map;
    markers.clearLayers();
    markerById.current.clear();
    const located = farms.filter((f) => f.lat != null && f.lng != null);
    for (const f of located) {
      const marker = L.circleMarker([f.lat!, f.lng!], { radius: 6, color: cssColor(f.color) ?? "#2d7465", fillOpacity: 0.8 })
        .bindPopup(`<a href="${f.href ?? `/fermes/${f.id}`}">${f.name.replace(/</g, "&lt;")}</a>`)
        .addTo(markers);
      markerById.current.set(f.id, marker);
    }
    refit.current = () => {
      ignoreMovesUntil.current = Date.now() + 500;
      const a = areaRef.current;
      if (a) m.fitBounds([[a.south, a.west], [a.north, a.east]], { animate: false });
      else if (located.length) {
        const frame = framingPoints(located.map((f) => ({ lat: f.lat!, lng: f.lng! })));
        m.fitBounds(L.latLngBounds(frame.map((f) => [f.lat, f.lng])), { maxZoom: 12, padding: [20, 20], animate: false });
      } else showFrance(m);
    };
    if (hasArea) return;
    programmatic.current = true;
    refit.current();
    programmatic.current = false;
  }, [map, farms, hasArea]);

  // Point mis en évidence : plus gros, au premier plan
  useEffect(() => {
    const marker = highlight != null ? markerById.current.get(highlight) : undefined;
    if (!marker) return;
    marker.setStyle({ radius: 11, weight: 4, fillOpacity: 1 }).bringToFront();
    return () => void marker.setStyle({ radius: 6, weight: 3, fillOpacity: 0.8 });
  }, [highlight, map, farms]);

  return (
    <div style={{ position: "relative" }}>
      <div ref={container} style={{ height, borderRadius: 8, border: "1px solid var(--border)" }} />
      {area && onAreaChange && (
        <div className="map-area-banner">
          Recherche limitée à la zone de la carte
          <button type="button" title="Rechercher partout" aria-label="Rechercher partout" onClick={() => onAreaChange(null)}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}
