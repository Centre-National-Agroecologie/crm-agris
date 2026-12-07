/**
 * Import groupé de fermes (outil MCP `import_farms`) : pour chaque fiche, recherche de doublons
 * (en base et dans le lot lui-même) puis création. En mode simulation (`dryRun`), rien n'est écrit :
 * on renvoie le plan, à faire valider par l'utilisateur.
 */
import { z } from "zod";
import { createFarm, farmCreateSchema, findSamePerson } from "./farms";
import { duplicateReasons, isApproxPrecision, type DuplicateReason, type FarmFingerprint } from "./dedup-rules";
import { loadFarmFingerprints } from "./dedup";
import { departmentFromPostalCode, normalizeEmail, normalizePhone } from "./normalize";
import { DEFAULT_COUNTRY } from "./countries";

const onDuplicateSchema = z.enum(["skip", "create"]);

export const importItemSchema = farmCreateSchema.extend({
  /** Repère libre pour retrouver la ligne d'origine dans le rapport (ex. « ligne 12 ») */
  ref: z.string().optional(),
  /** Remplace onDuplicate du lot pour cette fiche (ex. "create" pour un faux doublon vérifié) */
  onDuplicate: onDuplicateSchema.optional(),
});

export const importSchema = z.object({
  farms: z.array(importItemSchema).min(1).max(500),
  /** true (par défaut) : ne rien écrire, renvoyer le plan */
  dryRun: z.boolean().default(true),
  /**
   * Que faire d'une fiche qui ressemble à une ferme existante ou à une fiche précédente du lot :
   * l'ignorer (défaut) ou la créer quand même. Modifiable fiche par fiche (onDuplicate de la fiche).
   */
  onDuplicate: onDuplicateSchema.default("skip"),
});

type Item = z.output<typeof importItemSchema>;
export type ImportLine = {
  ref: string;
  name: string;
  status: "a_creer" | "creee" | "doublon_ignore" | "erreur";
  farmId?: number;
  /** Fermes existantes (ou fiches du lot) qui ressemblent à celle-ci */
  duplicates: { farmId?: number; ref?: string; name: string; reasons: DuplicateReason[] }[];
  /** Contacts déjà connus en base (ils seront rattachés, pas recréés) */
  knownContacts: { name: string; personId: number }[];
  error?: string;
};

function fingerprintOf(item: Item, id: number): FarmFingerprint {
  const country = item.country ?? DEFAULT_COUNTRY;
  const phones = [item.phone, ...item.contacts.map((c) => c.phone)].map((p) => normalizePhone(p, country)).filter((v): v is string => !!v);
  const emails = [item.email, ...item.contacts.map((c) => c.email)].map(normalizeEmail).filter((v): v is string => !!v);
  const contacts = item.contacts.map((c) => ({ firstName: c.firstName ?? null, lastName: c.lastName }));
  return {
    id,
    name: item.name,
    lat: item.lat ?? null,
    lng: item.lng ?? null,
    department: departmentFromPostalCode(item.postalCode, country) ?? (country === DEFAULT_COUNTRY ? item.department : null) ?? null,
    country,
    approxPoint: isApproxPrecision(item.geoPrecision),
    phones,
    emails,
    contacts,
  };
}

export async function importFarms(input: z.input<typeof importSchema>, ctx: { authorId: number | null; origin?: string }) {
  const { farms, dryRun, onDuplicate } = importSchema.parse(input);
  const existing = await loadFarmFingerprints();
  const report: ImportLine[] = [];
  /** Fiches du lot créées (ou à créer en simulation) : les suivantes sont comparées à elles comme à la base */
  const batch: { fp: FarmFingerprint; ref: string; farmId?: number }[] = [];

  for (const [i, item] of farms.entries()) {
    const ref = item.ref ?? `#${i + 1}`;
    const fp = fingerprintOf(item, -(i + 1)); // id négatif : fiche pas encore en base
    const duplicates: ImportLine["duplicates"] = [];
    for (const e of existing) {
      const reasons = duplicateReasons(fp, e);
      if (reasons.length) duplicates.push({ farmId: e.id, name: e.name, reasons });
    }
    for (const b of batch) {
      const reasons = duplicateReasons(fp, b.fp);
      if (reasons.length) duplicates.push({ ref: b.ref, farmId: b.farmId, name: b.fp.name, reasons });
    }
    const knownContacts: ImportLine["knownContacts"] = [];
    for (const c of item.contacts) {
      const personId = c.id ?? (await findSamePerson(c));
      if (personId) knownContacts.push({ name: [c.firstName, c.lastName].filter(Boolean).join(" "), personId });
    }
    const line: ImportLine = { ref, name: item.name, status: "a_creer", duplicates, knownContacts };
    // Même décision en simulation et en réel : un doublon d'une fiche du lot compte comme un doublon en base
    const isDuplicate = duplicates.length > 0 && (item.onDuplicate ?? onDuplicate) === "skip";

    if (isDuplicate) line.status = "doublon_ignore";
    else if (!dryRun) {
      try {
        const { ref: _ref, onDuplicate: _onDuplicate, ...farm } = item;
        line.farmId = await createFarm(farm, ctx);
        line.status = "creee";
      } catch (e) {
        line.status = "erreur";
        line.error = (e as Error).message;
      }
    }
    if (line.status === "a_creer" || line.status === "creee") batch.push({ fp, ref, farmId: line.farmId });
    report.push(line);
  }

  const count = (s: ImportLine["status"]) => report.filter((l) => l.status === s).length;
  return {
    dryRun,
    summary: {
      total: report.length,
      aCreer: count("a_creer"),
      creees: count("creee"),
      doublonsIgnores: count("doublon_ignore"),
      erreurs: count("erreur"),
      avecDoublonPossible: report.filter((l) => l.duplicates.length).length,
    },
    lines: report,
  };
}
