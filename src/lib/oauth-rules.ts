/**
 * Règles pures de l'OAuth du MCP (sans base) : URI de redirection acceptées, vérification PKCE, métadonnées.
 */

/** Durée de vie d'un code d'autorisation et d'un jeton d'accès OAuth */
export const CODE_TTL_MS = 5 * 60_000;
export const ACCESS_TOKEN_TTL_S = 3600;

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * URI de redirection acceptable à l'inscription d'un client : https, ou http sur la machine locale
 * (Claude Code, Claude Desktop), ou schéma propre à une application (ex. `cursor://…`). Jamais de fragment.
 */
export function isAllowedRedirectUri(uri: string): boolean {
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.hash) return false;
  if (u.protocol === "https:") return true;
  if (u.protocol === "http:") return LOOPBACK.has(u.hostname);
  // Schéma d'application privé (RFC 8252 §7.1) : contient un point (nom de domaine inversé) ou est connu
  return /^[a-z][a-z0-9+.-]*:$/.test(u.protocol) && !["javascript:", "data:", "file:", "vbscript:"].includes(u.protocol);
}

/**
 * L'URI demandée correspond-elle à une URI inscrite ? Égalité exacte, sauf le port des adresses locales,
 * choisi au moment de la connexion par l'application (RFC 8252 §7.3).
 */
export function redirectUriMatches(registered: string[], requested: string): boolean {
  if (registered.includes(requested)) return true;
  let req: URL;
  try {
    req = new URL(requested);
  } catch {
    return false;
  }
  if (req.protocol !== "http:" || !LOOPBACK.has(req.hostname)) return false;
  return registered.some((r) => {
    try {
      const reg = new URL(r);
      return reg.protocol === "http:" && reg.hostname === req.hostname && reg.pathname === req.pathname && reg.search === req.search;
    } catch {
      return false;
    }
  });
}

/** Challenge PKCE S256 d'un verifier : BASE64URL(SHA256(verifier)) */
export async function pkceChallenge(verifier: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return Buffer.from(buf).toString("base64url");
}

/** Vérifie un code_verifier (43 à 128 caractères non réservés, RFC 7636) contre le challenge enregistré */
export async function verifyPkce(verifier: string | null | undefined, challenge: string): Promise<boolean> {
  if (!verifier || !/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  return (await pkceChallenge(verifier)) === challenge;
}

/** Métadonnées du serveur d'autorisation (RFC 8414) */
export function authorizationServerMetadata(base: string) {
  return {
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/register`,
    revocation_endpoint: `${base}/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["mcp"],
  };
}

/** Métadonnées de la ressource protégée /mcp (RFC 9728) */
export function protectedResourceMetadata(base: string) {
  return {
    resource: `${base}/mcp`,
    authorization_servers: [base],
    bearer_methods_supported: ["header"],
    scopes_supported: ["mcp"],
    resource_name: "CRM Agris",
  };
}

/** Nom lisible d'une URI de redirection, affiché sur la page d'autorisation (contre l'hameçonnage) */
export function redirectLabel(uri: string): string {
  try {
    const u = new URL(uri);
    if (u.protocol === "http:" && LOOPBACK.has(u.hostname)) return "une application sur cet ordinateur";
    return u.protocol === "https:" ? u.hostname : u.protocol.replace(/:$/, "");
  } catch {
    return uri;
  }
}
