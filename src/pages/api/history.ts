import type { APIRoute } from "astro";
import { z } from "zod";
import { historySubjectTypes, interactionKinds } from "@/db/schema";
import { recordEvent } from "@/lib/history";
import { errorResponse } from "@/lib/http";

/** Ajout manuel d'une interaction (formulaire HTML ou JSON) */
export const POST: APIRoute = async ({ request, locals, redirect }) => {
  const isForm = request.headers.get("content-type")?.includes("form");
  const raw = isForm ? Object.fromEntries(await request.formData()) : await request.json();
  const parsed = z
    .object({
      subjectType: z.enum(historySubjectTypes),
      subjectId: z.coerce.number().int(),
      // L'historique de modification ne s'alimente que par les modifications elles-mêmes
      kind: z.enum(interactionKinds).default("note"),
      text: z.string().trim().min(1),
      occurredAt: z.string().optional(),
      redirect: z.string().optional(),
    })
    .safeParse(raw);
  if (!parsed.success) return errorResponse(parsed.error);
  const data = parsed.data;
  await recordEvent({
    subjects: [{ type: data.subjectType, id: data.subjectId }],
    kind: data.kind,
    text: data.text,
    authorId: locals.user!.id,
    occurredAt: data.occurredAt ? new Date(data.occurredAt) : undefined,
  });
  return isForm && data.redirect?.startsWith("/") ? redirect(data.redirect, 303) : Response.json({ ok: true });
};
