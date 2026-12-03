import type { APIRoute } from "astro";
import { geocode } from "@/lib/geocode";

export const GET: APIRoute = async ({ url }) => Response.json(await geocode(url.searchParams.get("q") ?? ""));
