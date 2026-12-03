import type { APIRoute } from "astro";
import { generateCodeVerifier, generateState } from "arctic";
import { google, workspaceDomain } from "@/lib/auth";

export const GET: APIRoute = ({ cookies, redirect, url }) => {
  const state = generateState();
  const verifier = generateCodeVerifier();
  const authUrl = google().createAuthorizationURL(state, verifier, ["openid", "email", "profile"]);
  authUrl.searchParams.set("hd", workspaceDomain()); // n'affiche que les comptes du Workspace
  authUrl.searchParams.set("prompt", "select_account");

  const opts = { path: "/", httpOnly: true, secure: true, sameSite: "lax" as const, maxAge: 600 };
  cookies.set("oauth_state", state, opts);
  cookies.set("oauth_verifier", verifier, opts);
  cookies.set("oauth_next", url.searchParams.get("next") ?? "/", opts);
  return redirect(authUrl.toString());
};
