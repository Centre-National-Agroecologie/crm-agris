import { z } from "zod";

/** Lit les filtres de recherche depuis la query string (?tagIds=1&tagIds=2&q=…) */
export function searchParamsToObject(params: URLSearchParams, arrays: string[]) {
  const out: Record<string, unknown> = {};
  for (const key of new Set(params.keys())) {
    out[key] = arrays.includes(key) ? params.getAll(key) : params.get(key);
  }
  return out;
}

export function errorResponse(e: unknown) {
  if (e instanceof z.ZodError) return Response.json({ error: "Données invalides", issues: e.issues }, { status: 400 });
  console.error(e);
  return Response.json({ error: (e as Error).message ?? "Erreur" }, { status: 500 });
}
