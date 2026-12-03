import type { APIRoute } from "astro";
import ExcelJS from "exceljs";
import { searchFarms } from "@/lib/farms";
import { searchParamsToObject } from "@/lib/http";
import { ARRAY_PARAMS } from "./index";

/** Export Excel des résultats de recherche (mêmes filtres que la liste) */
export const GET: APIRoute = async ({ url }) => {
  const filters = searchParamsToObject(url.searchParams, ARRAY_PARAMS);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Fermes");
  ws.columns = [
    { header: "ID", key: "id", width: 8 },
    { header: "Ferme", key: "name", width: 35 },
    { header: "Contacts", key: "contacts", width: 35 },
    { header: "Commune", key: "city", width: 25 },
    { header: "Département", key: "department", width: 12 },
    { header: "Ateliers", key: "ateliers", width: 40 },
    { header: "Latitude", key: "lat", width: 12 },
    { header: "Longitude", key: "lng", width: 12 },
  ];
  ws.getRow(1).font = { bold: true };
  let offset: number | null = 0;
  while (offset !== null) {
    const page = await searchFarms({ ...filters, offset, limit: 500 });
    for (const f of page.items) ws.addRow({ ...f, contacts: f.contacts.join(", "), ateliers: f.ateliers.join(", ") });
    offset = page.nextOffset;
  }
  const buffer = await wb.xlsx.writeBuffer();
  return new Response(buffer as ArrayBuffer, {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="fermes-${new Date().toISOString().slice(0, 10)}.xlsx"`,
    },
  });
};
