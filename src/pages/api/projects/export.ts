import type { APIRoute } from "astro";
import { PERIOD_LABELS, projectPeriod } from "@/lib/period";
import { searchProjects } from "@/lib/projects";
import { xlsxResponse } from "@/lib/xlsx";

/** Export Excel des projets (mêmes critères que la recherche : texte, périodes) */
export const GET: APIRoute = async ({ url }) => {
  const periods = url.searchParams.getAll("periods");
  const rows = (await searchProjects(url.searchParams.get("q") ?? "", 10_000)).filter((p) => !periods.length || periods.includes(projectPeriod(p)));
  return xlsxResponse("projets", "Projets", [
    { header: "ID", width: 8, value: (p) => p.id },
    { header: "Projet", width: 35, value: (p) => p.name },
    { header: "Description", width: 60, value: (p) => p.description },
    { header: "Début", width: 12, value: (p) => p.startDate?.toISOString().slice(0, 10) },
    { header: "Période", width: 12, value: (p) => PERIOD_LABELS[projectPeriod(p)] },
    { header: "Fin", width: 12, value: (p) => p.endDate?.toISOString().slice(0, 10) },
    { header: "Fermes", width: 10, value: (p) => p.farmCount },
    { header: "Personnes", width: 10, value: (p) => p.personCount },
  ], rows);
};
