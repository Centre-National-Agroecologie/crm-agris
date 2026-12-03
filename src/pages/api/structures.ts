import type { APIRoute } from "astro";
import { searchStructures } from "@/lib/structures";

export const GET: APIRoute = async ({ url }) => Response.json(await searchStructures(url.searchParams.get("q") ?? ""));
