import type { APIRoute } from "astro";
import { countryName } from "@/lib/countries";
import { STRUCTURE_TYPE_LABELS, searchStructures } from "@/lib/structures";
import { xlsxResponse } from "@/lib/xlsx";

/** Export Excel des structures (mêmes critères que la recherche : texte, types, départements) */
export const GET: APIRoute = async ({ url }) => {
  const types = url.searchParams.getAll("types");
  const departments = url.searchParams.getAll("departments");
  const rows = (await searchStructures(url.searchParams.get("q") ?? "", 10_000)).filter(
    (s) => (!types.length || types.includes(s.type)) && (!departments.length || departments.includes(s.department ?? "")),
  );
  return xlsxResponse("structures", "Structures", [
    { header: "ID", width: 8, value: (s) => s.id },
    { header: "Structure", width: 40, value: (s) => s.name },
    { header: "Type", width: 25, value: (s) => STRUCTURE_TYPE_LABELS[s.type] ?? s.type },
    { header: "Commune", width: 25, value: (s) => s.city },
    { header: "Département", width: 12, value: (s) => s.department },
    { header: "Région", width: 18, value: (s) => s.region },
    { header: "Pays", width: 14, value: (s) => countryName(s.country) },
    { header: "Site web", width: 35, value: (s) => s.website },
    { header: "Personnes", width: 12, value: (s) => s.personCount },
    { header: "Fermes", width: 12, value: (s) => s.farmCount },
  ], rows);
};
