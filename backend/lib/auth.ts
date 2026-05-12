import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";

const AUTH0_DOMAIN = process.env.AUTH0_DOMAIN;
const AUTH0_AUDIENCE = process.env.AUTH0_AUDIENCE;
const BACKEND_SECRET = process.env.BACKEND_SECRET;
const ALLOWED_EMAILS = (process.env.ALLOWED_EMAILS ?? "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

const auth0Configured = !!(AUTH0_DOMAIN && AUTH0_AUDIENCE);
const secretConfigured = !!BACKEND_SECRET;

if (!auth0Configured && !secretConfigured) {
  console.warn(
    "[auth] No auth configured. Set BACKEND_SECRET for shared-secret mode, or AUTH0_DOMAIN + AUTH0_AUDIENCE for Auth0.",
  );
}

const issuer = AUTH0_DOMAIN ? `https://${AUTH0_DOMAIN}/` : "";
const jwks = auth0Configured
  ? createRemoteJWKSet(new URL(`https://${AUTH0_DOMAIN}/.well-known/jwks.json`))
  : null;

export type AuthedUser = {
  sub: string;
  email?: string;
  mode: "secret" | "auth0";
  raw: JWTPayload | null;
};

export class AuthError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function requireAuth(req: Request): Promise<AuthedUser> {
  if (!auth0Configured && !secretConfigured) {
    throw new AuthError(500, "auth not configured");
  }
  const header = req.headers.get("authorization") ?? "";
  const m = header.match(/^Bearer\s+(.+)$/i);
  if (!m) throw new AuthError(401, "missing bearer token");
  const token = m[1];

  // Path 1: shared secret (skip Auth0). If BACKEND_SECRET is set, a matching
  // token short-circuits with full access. This is intentionally a single
  // string, not per-user — meant for personal use.
  if (secretConfigured && timingSafeEqual(token, BACKEND_SECRET!)) {
    return { sub: "secret", mode: "secret", raw: null };
  }

  // Path 2: Auth0 JWT.
  if (!auth0Configured || !jwks) {
    throw new AuthError(401, "invalid token");
  }
  let payload: JWTPayload;
  try {
    const verified = await jwtVerify(token, jwks, {
      issuer,
      audience: AUTH0_AUDIENCE,
    });
    payload = verified.payload;
  } catch {
    throw new AuthError(401, "invalid token");
  }

  const email = (payload as Record<string, unknown>)["email"] as string | undefined
    ?? (payload as Record<string, unknown>)["https://learn-chinese/email"] as string | undefined;

  if (ALLOWED_EMAILS.length > 0) {
    if (!email || !ALLOWED_EMAILS.includes(email.toLowerCase())) {
      throw new AuthError(403, "email not allowed");
    }
  }

  return { sub: String(payload.sub ?? ""), email, mode: "auth0", raw: payload };
}

export function authErrorResponse(err: unknown): Response {
  if (err instanceof AuthError) {
    return Response.json({ error: err.message }, { status: err.status });
  }
  return Response.json({ error: "auth error" }, { status: 500 });
}
