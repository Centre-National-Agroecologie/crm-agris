import type { APIRoute } from "astro";
import { geocode } from "@/lib/geocode";
import { normalizeCountry } from "@/lib/countries";

/** Recherche d'adresse (France par défaut ; country = code ISO pour un autre pays) */
export const GET: APIRoute = async ({ url }) =>
  Response.json(await geocode(url.searchParams.get("q") ?? "", 5, { country: normalizeCountry(url.searchParams.get("country")) }));
