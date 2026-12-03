import type { APIRoute } from "astro";
import { z } from "zod";
import { historyKinds, historySubjectTypes } from "@/db/schema";
import { recordEvent } from "@/lib/history";

/** Ajout manuel d'une interaction (formulaire HTML ou JSON) */
export const POST: APIRoute = async ({ request, locals, redirect }) => {
  const isForm = request.headers.get("content-type")?.includes("form");
  const raw = isForm ? Object.fromEntries(await request.formData()) : await request.json();
  const data = z
    .object({
      subjectType: z.enum(historySubjectTypes),
      subjectId: z.coerce.number().int(),
      kind: z.enum(historyKinds).default("note"),
      text: z.string().trim().min(1),
      occurredAt: z.string().optional(),
      redirect: z.string().optional(),
    })
    .parse(raw);
  await recordEvent({
    subjects: [{ type: data.subjectType, id: data.subjectId }],
    kind: data.kind,
    text: data.text,
    authorId: locals.user!.id,
    occurredAt: data.occurredAt ? new Date(data.occurredAt) : undefined,
  });
  return isForm && data.redirect?.startsWith("/") ? redirect(data.redirect, 303) : Response.json({ ok: true });
};
