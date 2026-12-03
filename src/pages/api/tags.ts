import type { APIRoute } from "astro";
import { tagCategories } from "@/db/schema";
import { suggestTags } from "@/lib/farms";

/** Autocomplétion des tags : ?category=… (facultatif, toutes catégories sinon) &q=… */
export const GET: APIRoute = async ({ url }) => {
  const category = url.searchParams.get("category") as (typeof tagCategories)[number] | null;
  if (category && !tagCategories.includes(category)) return Response.json({ error: "Catégorie inconnue" }, { status: 400 });
  return Response.json(await suggestTags(category ?? undefined, url.searchParams.get("q") ?? ""));
};
