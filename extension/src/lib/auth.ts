import { AUTH0_AUDIENCE, AUTH0_CLIENT_ID, AUTH0_DOMAIN, assertConfigured } from "./config";
import { getTokens, setTokens, type AuthTokens } from "./storage";

const REDIRECT_URI = chrome.identity?.getRedirectURL?.() ?? "";

function base64UrlEncode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256(input: string): Promise<Uint8Array> {
  const data = new TextEncoder().encode(input);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return new Uint8Array(buf);
}

function randomString(len = 64): string {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return base64UrlEncode(bytes);
}

function decodeJwtPayload<T = Record<string, unknown>>(jwt: string): T | null {
  try {
    const part = jwt.split(".")[1];
    const padded = part.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(padded)) as T;
  } catch {
    return null;
  }
}

export async function signIn(): Promise<AuthTokens> {
  assertConfigured();
  const verifier = randomString(64);
  const challenge = base64UrlEncode(await sha256(verifier));
  const state = randomString(16);

  const authorizeUrl = new URL(`https://${AUTH0_DOMAIN}/authorize`);
  authorizeUrl.searchParams.set("client_id", AUTH0_CLIENT_ID);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("redirect_uri", REDIRECT_URI);
  authorizeUrl.searchParams.set("scope", "openid profile email offline_access");
  authorizeUrl.searchParams.set("audience", AUTH0_AUDIENCE);
  authorizeUrl.searchParams.set("connection", "google-oauth2");
  authorizeUrl.searchParams.set("code_challenge", challenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("prompt", "select_account");

  const responseUrl = await chrome.identity.launchWebAuthFlow({
    url: authorizeUrl.toString(),
    interactive: true,
  });
  if (!responseUrl) throw new Error("auth flow returned no URL");

  const params = new URL(responseUrl).searchParams;
  if (params.get("state") !== state) throw new Error("auth state mismatch");
  const error = params.get("error");
  if (error) throw new Error(`auth error: ${error} ${params.get("error_description") ?? ""}`);
  const code = params.get("code");
  if (!code) throw new Error("auth code missing");

  const tokenRes = await fetch(`https://${AUTH0_DOMAIN}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "authorization_code",
      client_id: AUTH0_CLIENT_ID,
      code_verifier: verifier,
      code,
      redirect_uri: REDIRECT_URI,
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`token exchange failed: ${tokenRes.status} ${await tokenRes.text()}`);
  }
  const data = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    id_token?: string;
    expires_in: number;
  };

  const idPayload = data.id_token ? decodeJwtPayload<{ email?: string }>(data.id_token) : null;

  const tokens: AuthTokens = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    idToken: data.id_token,
    expiresAt: Date.now() + data.expires_in * 1000,
    email: idPayload?.email,
  };
  await setTokens(tokens);
  return tokens;
}

async function refresh(): Promise<AuthTokens> {
  const cur = await getTokens();
  if (!cur?.refreshToken) throw new Error("no refresh token; sign in again");
  const res = await fetch(`https://${AUTH0_DOMAIN}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "refresh_token",
      client_id: AUTH0_CLIENT_ID,
      refresh_token: cur.refreshToken,
    }),
  });
  if (!res.ok) throw new Error(`refresh failed: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    id_token?: string;
    expires_in: number;
  };
  const idPayload = data.id_token ? decodeJwtPayload<{ email?: string }>(data.id_token) : null;
  const next: AuthTokens = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? cur.refreshToken,
    idToken: data.id_token ?? cur.idToken,
    expiresAt: Date.now() + data.expires_in * 1000,
    email: idPayload?.email ?? cur.email,
  };
  await setTokens(next);
  return next;
}

export async function getAccessToken(opts: { force?: boolean } = {}): Promise<string | null> {
  let t = await getTokens();
  if (!t) return null;
  const expiringSoon = t.expiresAt - Date.now() < 60_000;
  if (opts.force || expiringSoon) {
    try {
      t = await refresh();
    } catch {
      return null;
    }
  }
  return t.accessToken;
}

export async function signOut(): Promise<void> {
  await setTokens(null);
  if (!AUTH0_DOMAIN || !AUTH0_CLIENT_ID) return;
  const url = new URL(`https://${AUTH0_DOMAIN}/v2/logout`);
  url.searchParams.set("client_id", AUTH0_CLIENT_ID);
  url.searchParams.set("returnTo", REDIRECT_URI);
  try {
    await chrome.identity.launchWebAuthFlow({ url: url.toString(), interactive: false });
  } catch {
    // best-effort; tokens already cleared locally
  }
}

export async function getCurrentEmail(): Promise<string | null> {
  const t = await getTokens();
  return t?.email ?? null;
}
