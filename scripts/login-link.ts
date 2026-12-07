/**
 * Crée un lien de connexion à usage unique (sans Google), pour les tests automatisés ou un dépannage.
 *
 *   bun run auth:login-link [email] [--next /fermes] [--minutes 15]
 *
 * Sans email : premier administrateur, sinon premier utilisateur. Le lien n'ouvre une session qu'une seule fois.
 */
import { asc, desc, eq } from "drizzle-orm";
import { db, pool } from "../src/db";
import { users } from "../src/db/schema";
import { createLoginToken } from "../src/lib/auth";

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const next = opt("next") ?? "/";
const minutes = Number(opt("minutes") ?? 15);
const email = args[0]?.toLowerCase();

const [user] = email
  ? await db.select().from(users).where(eq(users.email, email))
  : await db.select().from(users).orderBy(desc(users.isAdmin), asc(users.id)).limit(1);
if (!user) {
  console.error(email ? `Aucun utilisateur ${email} (il doit s'être connecté une fois avec Google).` : "Aucun utilisateur en base.");
  process.exit(1);
}
if (!Number.isFinite(minutes) || minutes <= 0) {
  console.error("--minutes doit être un nombre positif.");
  process.exit(1);
}

const { token, expiresAt } = await createLoginToken(user.id, minutes);
const url = new URL("/auth/token", process.env.APP_URL ?? "http://localhost:4321");
url.searchParams.set("token", token);
if (next !== "/") url.searchParams.set("next", next);
console.error(`Lien de connexion pour ${user.email}, usage unique, valable jusqu'à ${expiresAt.toLocaleTimeString("fr-FR")} :`);
console.log(url.toString());
await pool.end();
