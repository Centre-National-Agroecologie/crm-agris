import type { APIRoute } from "astro";
import { tagCategories } from "@/db/schema";
import { suggestTags } from "@/lib/farms";

export const GET: APIRoute = async ({ url }) => {
  const category = url.searchParams.get("category") as (typeof tagCategories)[number];
  if (!tagCategories.includes(category)) return Response.json({ error: "Catégorie inconnue" }, { status: 400 });
  return Response.json(await suggestTags(category, url.searchParams.get("q") ?? ""));
};
