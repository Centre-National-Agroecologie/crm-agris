/**
 * Authentification : connexion Google Workspace (OAuth2/OIDC via arctic), ou lien de connexion à usage unique
 * créé en ligne de commande (tests automatisés). Sessions stockées en base (seul le hash SHA-256 du jeton est conservé).
 */
import { Google, decodeIdToken } from "arctic";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/db";
import { loginTokens, sessions, users, type User } from "@/db/schema";

export const SESSION_COOKIE = "agris_session";
const SESSION_DAYS = 30;

export function google() {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, APP_URL } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !APP_URL) {
    throw new Error("GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET et APP_URL doivent être définis");
  }
  return new Google(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, `${APP_URL}/auth/callback`);
}

export const workspaceDomain = () => process.env.GOOGLE_WORKSPACE_DOMAIN ?? "centre-national-agroecologie.fr";

export async function sha256(value: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Buffer.from(buf).toString("hex");
}

export function randomToken(bytes = 32): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString("base64url");
}

type GoogleClaims = { sub: string; email: string; email_verified?: boolean; name?: string; picture?: string; hd?: string };

/** Vérifie les claims de l'ID token Google et crée/met à jour l'utilisateur. */
export async function upsertUserFromIdToken(idToken: string): Promise<User> {
  const claims = decodeIdToken(idToken) as GoogleClaims;
  if (claims.hd !== workspaceDomain() || !claims.email_verified) {
    throw new Error(`Seuls les comptes Google Workspace @${workspaceDomain()} sont autorisés.`);
  }
  const values = {
    email: claims.email.toLowerCase(),
    name: claims.name ?? claims.email,
    picture: claims.picture ?? null,
    googleSub: claims.sub,
    lastLoginAt: new Date(),
  };
  await db
    .insert(users)
    .values(values)
    .onDuplicateKeyUpdate({ set: { name: values.name, picture: values.picture, email: values.email, lastLoginAt: values.lastLoginAt } });
  const [user] = await db.select().from(users).where(eq(users.googleSub, claims.sub));
  return user!;
}

export async function createSession(userId: number): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.insert(sessions).values({ id: await sha256(token), userId, expiresAt });
  return { token, expiresAt };
}

/** Renvoie l'utilisateur de la session, et prolonge la session si elle expire bientôt. */
export async function validateSession(token: string): Promise<User | null> {
  const id = await sha256(token);
  const [row] = await db
    .select({ user: users, expiresAt: sessions.expiresAt })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, id));
  if (!row) return null;
  if (row.expiresAt.getTime() < Date.now()) {
    await db.delete(sessions).where(eq(sessions.id, id));
    return null;
  }
  if (row.expiresAt.getTime() - Date.now() < (SESSION_DAYS / 2) * 86_400_000) {
    await db.update(sessions).set({ expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000) }).where(eq(sessions.id, id));
  }
  return row.user;
}

export async function invalidateSession(token: string) {
  await db.delete(sessions).where(eq(sessions.id, await sha256(token)));
}

/** Crée un lien de connexion à usage unique valable `minutes` minutes ; renvoie le jeton en clair. */
export async function createLoginToken(userId: number, minutes = 15): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + minutes * 60_000);
  await db.insert(loginTokens).values({ userId, tokenHash: await sha256(token), expiresAt });
  return { token, expiresAt };
}

/** Consomme un lien de connexion (une seule fois, avant expiration) ; renvoie l'id de l'utilisateur, ou null. */
export async function consumeLoginToken(token: string): Promise<number | null> {
  const tokenHash = await sha256(token);
  // Mise à jour conditionnelle : deux utilisations simultanées ne peuvent pas réussir toutes les deux
  const [res] = await db
    .update(loginTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(loginTokens.tokenHash, tokenHash), isNull(loginTokens.usedAt), gt(loginTokens.expiresAt, new Date())));
  if (res.affectedRows !== 1) return null;
  const [row] = await db.select({ userId: loginTokens.userId }).from(loginTokens).where(eq(loginTokens.tokenHash, tokenHash));
  return row?.userId ?? null;
}
