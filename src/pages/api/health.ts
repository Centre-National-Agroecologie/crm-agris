import type { APIRoute } from "astro";
import { sql } from "drizzle-orm";
import { db } from "@/db";

export const GET: APIRoute = async () => {
  try {
    await db.execute(sql`select 1`);
    return Response.json({ status: "ok" });
  } catch {
    return Response.json({ status: "error", db: "unreachable" }, { status: 503 });
  }
};
