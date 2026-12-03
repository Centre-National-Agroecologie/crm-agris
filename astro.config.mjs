// @ts-check
import { defineConfig } from "astro/config";
import node from "@astrojs/node";
import react from "@astrojs/react";

export default defineConfig({
  output: "server",
  adapter: node({ mode: "standalone" }),
  integrations: [react()],
  site: process.env.APP_URL,
  server: { host: true, port: 4321 },
  vite: {
    server: {
      // Le serveur de dev est derrière Traefik (reverse proxy) : on accepte les hôtes du domaine
      allowedHosts: [".centre-national-agroecologie.fr", "localhost"],
      hmr: { clientPort: 443, protocol: "wss" },
    },
  },
});
