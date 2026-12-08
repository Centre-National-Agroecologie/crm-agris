import type { APIRoute } from "astro";
import { countryName } from "@/lib/countries";
import { searchPersons } from "@/lib/person-search";
import { searchParamsToObject } from "@/lib/http";
import { formatPhone } from "@/lib/normalize";
import { allPages, xlsxResponse } from "@/lib/xlsx";
import { ARRAY_PARAMS } from "./index";

/** Export Excel des personnes (mêmes filtres que la recherche) */
export const GET: APIRoute = async ({ url }) => {
  const filters = searchParamsToObject(url.searchParams, ARRAY_PARAMS);
  const people = await allPages((offset) => searchPersons({ ...filters, offset, limit: 500 }));
  return xlsxResponse("personnes", "Personnes", [
    { header: "ID", width: 8, value: (a) => a.id },
    { header: "Prénom", value: (a) => a.firstName },
    { header: "Nom", value: (a) => a.lastName },
    { header: "Rôles", width: 22, value: (a) => [a.isAdvisor && "personne relais", a.isFarmer && "agriculteur"].filter(Boolean).join(", ") },
    { header: "Email", width: 30, value: (a) => a.email },
    { header: "Téléphone", width: 18, value: (a) => formatPhone(a.phone) },
    { header: "Structures", width: 35, value: (a) => a.structures.map((s) => s.name).join(", ") },
    { header: "Thématiques", width: 40, value: (a) => a.tags.map((t) => t.name).join(", ") },
    { header: "Commune", value: (a) => a.city },
    { header: "Département", width: 12, value: (a) => a.department },
    { header: "Région", width: 18, value: (a) => a.region },
    { header: "Pays", width: 14, value: (a) => countryName(a.country) },
    { header: "Fermes suivies", width: 14, value: (a) => a.farmCount },
    { header: "Contact de fermes", width: 16, value: (a) => a.contactFarmCount },
    { header: "Dernière interaction", width: 20, value: (a) => a.lastInteraction?.slice(0, 10) },
    { header: "Statut", width: 16, value: (a) => (a.status === "active" ? "" : "ne plus solliciter") },
  ], people);
};
