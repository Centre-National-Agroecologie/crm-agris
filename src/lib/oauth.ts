/**
 * OAuth 2.1 du MCP : l'utilisateur ajoute l'URL /mcp comme connecteur dans Claude, se connecte au CRM (Google)
 * et clique « Autoriser ». Claude s'inscrit seul (enregistrement dynamique), obtient un code (PKCE), puis un jeton
 * d'accès d'une heure renouvelé automatiquement. Chaque connexion autorisée est une ligne de `api_tokens`,
 * visible et révocable sur /compte. Seuls les hash SHA-256 des codes et jetons sont stockés.
 */
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { apiTokens, oauthClients, oauthCodes } from "@/db/schema";
import { randomToken, sha256 } from "./auth";
import { ACCESS_TOKEN_TTL_S, CODE_TTL_MS, isAllowedRedirectUri, verifyPkce } from "./oauth-rules";

/** Erreur au format OAuth (`error`, `error_description`) */
export class OAuthError extends Error {
  constructor(
    public code: string,
    description: string,
    public status = 400,
  ) {
    super(description);
  }
  toResponse(headers: HeadersInit = {}) {
    return Response.json({ error: this.code, error_description: this.message }, { status: this.status, headers });
  }
}

/** Adresse publique de l'application (pas l'origine interne derrière le proxy) */
export const appUrl = (fallback: string) => (process.env.APP_URL ?? fallback).replace(/\/$/, "");

export async function registerClient(input: { client_name?: unknown; redirect_uris?: unknown }) {
  const uris = input.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || !uris.every((u) => typeof u === "string" && isAllowedRedirectUri(u))) {
    throw new OAuthError("invalid_redirect_uri", "redirect_uris doit contenir des URI https ou http://localhost");
  }
  const name = typeof input.client_name === "string" && input.client_name.trim() ? input.client_name.trim().slice(0, 255) : "Client MCP";
  const id = randomToken(24);
  await db.insert(oauthClients).values({ id, name, redirectUris: uris as string[] });
  return { client_id: id, client_name: name, redirect_uris: uris as string[] };
}

export async function getClient(id: string | null | undefined) {
  if (!id) return null;
  const [client] = await db.select().from(oauthClients).where(eq(oauthClients.id, id));
  return client ?? null;
}

export async function createAuthorizationCode(p: { clientId: string; userId: number; redirectUri: string; codeChallenge: string }) {
  const code = randomToken();
  await db.insert(oauthCodes).values({ ...p, id: await sha256(code), expiresAt: new Date(Date.now() + CODE_TTL_MS) });
  return code;
}

async function newTokenPair() {
  const accessToken = `agris_at_${randomToken()}`;
  const refreshToken = `agris_rt_${randomToken()}`;
  return {
    accessToken,
    refreshToken,
    hashes: { tokenHash: await sha256(accessToken), refreshHash: await sha256(refreshToken), expiresAt: new Date(Date.now() + ACCESS_TOKEN_TTL_S * 1000) },
  };
}

const tokenResponse = (p: { accessToken: string; refreshToken: string }) => ({
  access_token: p.accessToken,
  token_type: "Bearer",
  expires_in: ACCESS_TOKEN_TTL_S,
  refresh_token: p.refreshToken,
  scope: "mcp",
});

/** grant_type=authorization_code : code à usage unique + vérification PKCE → jetons */
export async function exchangeCode(p: { code?: string | null; clientId?: string | null; redirectUri?: string | null; codeVerifier?: string | null }) {
  if (!p.code || !p.clientId) throw new OAuthError("invalid_request", "code et client_id sont obligatoires");
  const id = await sha256(p.code);
  const [row] = await db.select().from(oauthCodes).where(eq(oauthCodes.id, id));
  if (!row || row.clientId !== p.clientId || row.usedAt || row.expiresAt.getTime() < Date.now()) {
    throw new OAuthError("invalid_grant", "Code d'autorisation invalide, expiré ou déjà utilisé");
  }
  if (p.redirectUri && p.redirectUri !== row.redirectUri) throw new OAuthError("invalid_grant", "redirect_uri différente de celle de l'autorisation");
  if (!(await verifyPkce(p.codeVerifier, row.codeChallenge))) throw new OAuthError("invalid_grant", "code_verifier incorrect");
  // Mise à jour conditionnelle : un code ne sert qu'une fois, même en cas d'appels simultanés
  const [res] = await db.update(oauthCodes).set({ usedAt: new Date() }).where(and(eq(oauthCodes.id, id), isNull(oauthCodes.usedAt)));
  if (res.affectedRows !== 1) throw new OAuthError("invalid_grant", "Code d'autorisation déjà utilisé");

  const client = await getClient(row.clientId);
  const pair = await newTokenPair();
  await db.transaction(async (tx) => {
    // Nouvelle autorisation du même client : l'ancienne connexion est remplacée
    await tx
      .update(apiTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiTokens.userId, row.userId), eq(apiTokens.clientId, row.clientId), isNull(apiTokens.revokedAt)));
    await tx.insert(apiTokens).values({ userId: row.userId, clientId: row.clientId, name: client?.name ?? "Client MCP", ...pair.hashes });
  });
  return tokenResponse(pair);
}

/** grant_type=refresh_token : nouveau jeton d'accès, et nouveau jeton de renouvellement (rotation) */
export async function refreshTokens(p: { refreshToken?: string | null; clientId?: string | null }) {
  if (!p.refreshToken) throw new OAuthError("invalid_request", "refresh_token est obligatoire");
  const refreshHash = await sha256(p.refreshToken);
  const [row] = await db.select().from(apiTokens).where(and(eq(apiTokens.refreshHash, refreshHash), isNull(apiTokens.revokedAt)));
  if (!row || (p.clientId && row.clientId !== p.clientId)) throw new OAuthError("invalid_grant", "Jeton de renouvellement invalide ou révoqué");
  const pair = await newTokenPair();
  const [res] = await db.update(apiTokens).set(pair.hashes).where(and(eq(apiTokens.id, row.id), eq(apiTokens.refreshHash, refreshHash)));
  if (res.affectedRows !== 1) throw new OAuthError("invalid_grant", "Jeton de renouvellement déjà utilisé");
  return tokenResponse(pair);
}

/** Révocation (RFC 7009) d'un jeton d'accès ou de renouvellement : toute la connexion est révoquée */
export async function revokeToken(token: string | null | undefined) {
  if (!token) return;
  const hash = await sha256(token);
  for (const col of [apiTokens.tokenHash, apiTokens.refreshHash]) {
    await db.update(apiTokens).set({ revokedAt: new Date() }).where(and(eq(col, hash), isNull(apiTokens.revokedAt)));
  }
}


/** En-têtes CORS des points d'entrée OAuth publics (clients MCP s'exécutant dans un navigateur) */
export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version",
};

/** Paramètres d'une requête POST, en formulaire (standard OAuth) ou en JSON */
export async function readParams(request: Request): Promise<Record<string, string>> {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(body).map(([k, v]) => [k, String(v)]));
  }
  return Object.fromEntries([...(await request.formData().catch(() => new FormData())).entries()].map(([k, v]) => [k, String(v)]));
}
