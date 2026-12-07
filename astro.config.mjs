// @ts-check
import { defineConfig } from "astro/config";
import node from "@astrojs/node";
import react from "@astrojs/react";

const appUrl = process.env.APP_URL ? new URL(process.env.APP_URL) : null;

export default defineConfig({
  output: "server",
  adapter: node({ mode: "standalone" }),
  integrations: [react()],
  site: process.env.APP_URL,
  security: {
    // Derrière Traefik (TLS terminé par le proxy) : faire confiance à X-Forwarded-Host/Proto pour l'hôte public,
    // sans quoi la vérification d'origine des formulaires (POST) compare https:// à http:// et répond 403.
    allowedDomains: appUrl ? [{ hostname: appUrl.hostname, protocol: appUrl.protocol.replace(":", "") }] : [],
  },
  server: { host: true, port: 4321 },
  vite: {
    server: {
      // Le serveur de dev est derrière Traefik (reverse proxy) : on accepte les hôtes du domaine
      allowedHosts: [".centre-national-agroecologie.fr", "localhost"],
      hmr: { clientPort: 443, protocol: "wss" },
    },
  },
});
