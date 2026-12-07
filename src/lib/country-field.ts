/** Champ « pays » des schémas de saisie (fiches, import, MCP) : code ISO ou nom, normalisé en code */
import { z } from "zod";
import { normalizeCountry } from "./countries";

/** Pays : code ISO (« BE ») ou nom (« Belgique ») ; France par défaut */
export const countryField = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const code = normalizeCountry(v);
    if (!code) ctx.addIssue({ code: "custom", message: `Pays inconnu : « ${v} » (code ISO attendu, ex. BE, CH, MA)` });
    return code ?? v;
  })
  .describe("Pays : code ISO 3166-1 alpha-2 (FR, BE, CH, MA…) ; France par défaut. Le département ne s'emploie qu'en France ; ailleurs, renseigner region (province, État).");

