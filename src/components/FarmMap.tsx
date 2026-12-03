import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";

type Point = { id: number; name: string; lat: number | null; lng: number | null; href?: string; color?: string };

/** Carte de points (fermes par défaut, ou tout point avec `href`) — Leaflet + OpenStreetMap, centrée sur la France. */
export default function FarmMap({ farms, height = 600 }: { farms: Point[]; height?: number }) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let map: import("leaflet").Map | undefined;
    (async () => {
      const L = await import("leaflet"); // Leaflet a besoin de `window` : import côté client uniquement
      if (!container.current) return;
      map = L.map(container.current).setView([46.6, 2.4], 6);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "© contributeurs OpenStreetMap",
        maxZoom: 18,
      }).addTo(map);
      const located = farms.filter((f) => f.lat != null && f.lng != null);
      for (const f of located) {
        L.circleMarker([f.lat!, f.lng!], { radius: 6, color: f.color ?? "#2f6b3a", fillOpacity: 0.8 })
          .bindPopup(`<a href="${f.href ?? `/fermes/${f.id}`}">${f.name.replace(/</g, "&lt;")}</a>`)
          .addTo(map);
      }
      if (located.length) map.fitBounds(L.latLngBounds(located.map((f) => [f.lat!, f.lng!])), { maxZoom: 12, padding: [20, 20] });
    })();
    return () => {
      map?.remove();
    };
  }, [farms]);

  return <div ref={container} style={{ height, borderRadius: 8, border: "1px solid var(--border)" }} />;
}
