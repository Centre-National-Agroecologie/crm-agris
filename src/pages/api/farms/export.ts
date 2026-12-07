import type { APIRoute } from "astro";
import { countryName } from "@/lib/countries";
import { searchFarms } from "@/lib/farms";
import { searchParamsToObject } from "@/lib/http";
import { allPages, xlsxResponse } from "@/lib/xlsx";
import { ARRAY_PARAMS } from "./index";

/** Export Excel des résultats de recherche (mêmes filtres que la liste) */
export const GET: APIRoute = async ({ url }) => {
  const filters = searchParamsToObject(url.searchParams, ARRAY_PARAMS);
  const farms = await allPages((offset) => searchFarms({ ...filters, offset, limit: 500 }));
  return xlsxResponse("fermes", "Fermes", [
    { header: "ID", width: 8, value: (f) => f.id },
    { header: "Ferme", width: 35, value: (f) => f.name },
    { header: "Contacts", width: 35, value: (f) => f.contacts.join(", ") },
    { header: "Commune", width: 25, value: (f) => f.city },
    { header: "Département", width: 12, value: (f) => f.department },
    { header: "Région", width: 18, value: (f) => f.region },
    { header: "Pays", width: 14, value: (f) => countryName(f.country) },
    { header: "Ateliers", width: 40, value: (f) => f.ateliers.join(", ") },
    { header: "Latitude", width: 12, value: (f) => f.lat },
    { header: "Longitude", width: 12, value: (f) => f.lng },
  ], farms);
};
