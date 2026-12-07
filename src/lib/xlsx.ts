/**
 * Export Excel des pages de recherche : une feuille, en-têtes en gras, nom de fichier daté.
 */
import ExcelJS from "exceljs";

export type XlsxColumn<R> = { header: string; width?: number; value: (row: R) => string | number | null | undefined };

export async function xlsxResponse<R>(name: string, sheet: string, columns: XlsxColumn<R>[], rows: Iterable<R>): Promise<Response> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheet);
  ws.columns = columns.map((c) => ({ header: c.header, width: c.width ?? 20 }));
  ws.getRow(1).font = { bold: true };
  for (const r of rows) ws.addRow(columns.map((c) => c.value(r) ?? null));
  const buffer = await wb.xlsx.writeBuffer();
  return new Response(buffer as ArrayBuffer, {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.xlsx"`,
    },
  });
}

/** Parcourt toutes les pages d'une recherche paginée (offset / nextOffset) */
export async function allPages<T>(fetchPage: (offset: number) => Promise<{ items: T[]; nextOffset: number | null }>): Promise<T[]> {
  const out: T[] = [];
  let offset: number | null = 0;
  while (offset !== null) {
    const page = await fetchPage(offset);
    out.push(...page.items);
    offset = page.nextOffset;
  }
  return out;
}
