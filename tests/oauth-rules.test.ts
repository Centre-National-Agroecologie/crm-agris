import { describe, expect, test } from "bun:test";
import { isAllowedRedirectUri, pkceChallenge, redirectLabel, redirectUriMatches, verifyPkce } from "../src/lib/oauth-rules";

describe("isAllowedRedirectUri", () => {
  test("https, localhost et schémas d'application acceptés", () => {
    expect(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(isAllowedRedirectUri("http://localhost:33418/callback")).toBe(true);
    expect(isAllowedRedirectUri("http://127.0.0.1/cb")).toBe(true);
    expect(isAllowedRedirectUri("cursor://anysphere.cursor-retrieval/oauth/callback")).toBe(true);
  });
  test("http distant, fragment, schémas dangereux et texte refusés", () => {
    expect(isAllowedRedirectUri("http://evil.example/cb")).toBe(false);
    expect(isAllowedRedirectUri("https://claude.ai/cb#x")).toBe(false);
    expect(isAllowedRedirectUri("javascript:alert(1)")).toBe(false);
    expect(isAllowedRedirectUri("pas une url")).toBe(false);
  });
});

describe("redirectUriMatches", () => {
  test("égalité exacte", () => {
    expect(redirectUriMatches(["https://claude.ai/cb"], "https://claude.ai/cb")).toBe(true);
    expect(redirectUriMatches(["https://claude.ai/cb"], "https://claude.ai/cb2")).toBe(false);
  });
  test("port libre seulement pour les adresses locales", () => {
    expect(redirectUriMatches(["http://localhost/callback"], "http://localhost:51234/callback")).toBe(true);
    expect(redirectUriMatches(["http://localhost/callback"], "http://localhost:51234/autre")).toBe(false);
    expect(redirectUriMatches(["http://localhost/callback"], "http://127.0.0.1:51234/callback")).toBe(false);
    expect(redirectUriMatches(["https://claude.ai/cb"], "https://claude.ai:8443/cb")).toBe(false);
  });
});

describe("PKCE", () => {
  // Exemple de la RFC 7636, annexe B
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
  test("challenge S256 conforme à la RFC", async () => {
    expect(await pkceChallenge(verifier)).toBe(challenge);
  });
  test("vérification", async () => {
    expect(await verifyPkce(verifier, challenge)).toBe(true);
    expect(await verifyPkce(verifier + "x", challenge)).toBe(false);
    expect(await verifyPkce("court", challenge)).toBe(false);
    expect(await verifyPkce(null, challenge)).toBe(false);
  });
});

test("redirectLabel", () => {
  expect(redirectLabel("https://claude.ai/api/mcp/auth_callback")).toBe("claude.ai");
  expect(redirectLabel("http://localhost:4000/cb")).toBe("une application sur cet ordinateur");
});
