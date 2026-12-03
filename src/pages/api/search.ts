import type { APIRoute } from "astro";
import { globalSearch } from "@/lib/search";

/** Recherche globale (?q=…&limit=…) : fermes, personnes, structures, projets */
export const GET: APIRoute = async ({ url }) =>
  Response.json(await globalSearch(url.searchParams.get("q") ?? "", Math.min(Number(url.searchParams.get("limit") ?? 8), 100)));
