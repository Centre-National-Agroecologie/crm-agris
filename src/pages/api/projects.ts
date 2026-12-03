import type { APIRoute } from "astro";
import { searchProjects } from "@/lib/projects";

export const GET: APIRoute = async ({ url }) => Response.json(await searchProjects(url.searchParams.get("q") ?? ""));
