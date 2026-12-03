import type { APIRoute } from "astro";
import { z } from "zod";
import { dismissDuplicate, listDuplicateCandidates, MERGEABLE_FIELDS, mergeFarms } from "@/lib/dedup";
import { errorResponse } from "@/lib/http";

/** Paires de fermes susceptibles d'être des doublons */
export const GET: APIRoute = async ({ url }) => Response.json(await listDuplicateCandidates(Math.min(Number(url.searchParams.get("limit") ?? 20), 100)));

const decisionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("merge"),
    keepId: z.number().int(),
    removeId: z.number().int(),
    /** Pour chaque champ : valeur de la ferme conservée ("keep") ou de l'autre ("other") */
    choices: z.partialRecord(z.enum(MERGEABLE_FIELDS), z.enum(["keep", "other"])).default({}),
  }),
  z.object({ action: z.literal("dismiss"), farmIds: z.tuple([z.number().int(), z.number().int()]) }),
]);

/** Décision sur une paire : fusion ou « fermes distinctes » */
export const POST: APIRoute = async ({ request, locals }) => {
  try {
    const d = decisionSchema.parse(await request.json());
    const ctx = { authorId: locals.user!.id };
    if (d.action === "merge") await mergeFarms(d.keepId, d.removeId, d.choices, ctx);
    else await dismissDuplicate(d.farmIds[0], d.farmIds[1], ctx);
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
};
