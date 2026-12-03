/**
 * Import groupé de fermes (outil MCP `import_farms`) : pour chaque fiche, recherche de doublons
 * (en base et dans le lot lui-même) puis création. En mode simulation (`dryRun`), rien n'est écrit :
 * on renvoie le plan, à faire valider par l'utilisateur.
 */
import { z } from "zod";
import { createFarm, farmCreateSchema, findSamePerson } from "./farms";
import { duplicateReasons, type DuplicateReason, type FarmFingerprint } from "./dedup-rules";
import { loadFarmFingerprints } from "./dedup";
import { normalizeEmail, normalizePhone } from "./normalize";

export const importItemSchema = farmCreateSchema.extend({
  /** Repère libre pour retrouver la ligne d'origine dans le rapport (ex. « ligne 12 ») */
  ref: z.string().optional(),
});

export const importSchema = z.object({
  farms: z.array(importItemSchema).min(1).max(500),
  /** true (par défaut) : ne rien écrire, renvoyer le plan */
  dryRun: z.boolean().default(true),
  /** Que faire d'une fiche qui ressemble à une ferme existante : l'ignorer (défaut) ou la créer quand même */
  onDuplicate: z.enum(["skip", "create"]).default("skip"),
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
  const phones = [item.phone, ...item.contacts.map((c) => c.phone)].map(normalizePhone).filter((v): v is string => !!v);
  const emails = [item.email, ...item.contacts.map((c) => c.email)].map(normalizeEmail).filter((v): v is string => !!v);
  return { id, name: item.name, lat: item.lat ?? null, lng: item.lng ?? null, phones, emails };
}

export async function importFarms(input: z.input<typeof importSchema>, ctx: { authorId: number | null; origin?: string }) {
  const { farms, dryRun, onDuplicate } = importSchema.parse(input);
  const existing = await loadFarmFingerprints();
  const report: ImportLine[] = [];
  const batch: { fp: FarmFingerprint; ref: string }[] = [];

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
      if (reasons.length) duplicates.push({ ref: b.ref, name: b.fp.name, reasons });
    }
    const knownContacts: ImportLine["knownContacts"] = [];
    for (const c of item.contacts) {
      const personId = c.id ?? (await findSamePerson(c));
      if (personId) knownContacts.push({ name: [c.firstName, c.lastName].filter(Boolean).join(" "), personId });
    }
    const line: ImportLine = { ref, name: item.name, status: "a_creer", duplicates, knownContacts };
    const isDuplicate = duplicates.some((d) => d.farmId !== undefined) && onDuplicate === "skip";

    if (isDuplicate) line.status = "doublon_ignore";
    else if (!dryRun) {
      try {
        const { ref: _ref, ...farm } = item;
        line.farmId = await createFarm(farm, ctx);
        line.status = "creee";
        existing.push({ ...fp, id: line.farmId });
      } catch (e) {
        line.status = "erreur";
        line.error = (e as Error).message;
      }
    }
    if (line.status !== "doublon_ignore") batch.push({ fp, ref });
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
