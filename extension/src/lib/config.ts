// Public, build-time configuration. None of these are secrets — they're the
// public OAuth client identifiers and the user-overridable backend URL.
// Auth0 vars are optional: if missing, the extension still builds; only the
// "Sign in with Google" path is unavailable (use shared-secret mode in
// Options instead).
export const AUTH0_DOMAIN = (import.meta.env.VITE_AUTH0_DOMAIN as string | undefined) ?? "";
export const AUTH0_CLIENT_ID = (import.meta.env.VITE_AUTH0_CLIENT_ID as string | undefined) ?? "";
export const AUTH0_AUDIENCE = (import.meta.env.VITE_AUTH0_AUDIENCE as string | undefined) ?? "";
export const DEFAULT_BACKEND_URL = (import.meta.env.VITE_DEFAULT_BACKEND_URL as string | undefined)
  ?? "http://localhost:3000";

export function assertConfigured() {
  if (!AUTH0_DOMAIN || !AUTH0_CLIENT_ID || !AUTH0_AUDIENCE) {
    throw new Error(
      "Auth0 not configured. Either paste a backend secret in Settings, or set VITE_AUTH0_DOMAIN, VITE_AUTH0_CLIENT_ID, and VITE_AUTH0_AUDIENCE in extension/.env.",
    );
  }
}
