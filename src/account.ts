import { createClient } from "@supabase/supabase-js";
import { db } from "./data";

export type Profile = { username: string; email: string; verified: boolean };
export type Backup = { codes: string[]; warning?: string };
export async function account<T>(
  action: string,
  fields: Record<string, string> = {},
): Promise<T> {
  const { data, error } = await db.functions.invoke("checker-auth", {
    body: { action, ...fields },
  });
  if (error) {
    const info = await error.context?.json?.().catch(() => null);
    throw Error(
      info?.error ??
        "Could not reach Cinema Checker. Check your connection and try again.",
    );
  }
  return data;
}
export async function login(username: string, password: string) {
  const { session } = await account<{
    session: { access_token: string; refresh_token: string };
  }>("login", { username, password });
  const { error } = await db.auth.setSession(session);
  if (error) throw error;
}

const pending = "cinema-email-request";
function emailClient() {
  // Keep only the PKCE verifier across the email link. Do not store the contact session.
  return createClient(
    import.meta.env.VITE_SUPABASE_URL,
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    {
      auth: {
        flowType: "pkce",
        storageKey: "cinema-proof",
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storage: {
          getItem: (key) => localStorage.getItem(key),
          removeItem: (key) => localStorage.removeItem(key),
          setItem: (key, value) => {
            if (key.endsWith("-code-verifier"))
              localStorage.setItem(key, value);
          },
        },
      },
    },
  );
}
export async function sendLink(
  purpose: "verify" | "reset",
  username: string,
  email: string,
) {
  const mail = emailClient();
  const { error } = await mail.auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    options: {
      shouldCreateUser: purpose === "verify",
      emailRedirectTo: location.origin + "/",
    },
  });
  if (error)
    throw Error(
      "Could not send a link. Check the address or use a recovery code. If this continues, contact your administrator.",
    );
  localStorage.setItem(pending, JSON.stringify({ purpose, username }));
}
export async function finishLink() {
  const url = new URL(location.href);
  const code = url.searchParams.get("code");
  if (
    !code &&
    !url.searchParams.has("error") &&
    !location.hash.includes("error=")
  )
    return;
  history.replaceState(null, "", url.pathname);
  const request = JSON.parse(localStorage.getItem(pending) ?? "null");
  localStorage.removeItem(pending);
  const expired =
    "Open the newest email link in the same browser where you requested it, or request a new link.";
  if (!code || !request) throw Error(expired);
  const { data, error } = await emailClient().auth.exchangeCodeForSession(code);
  if (error || !data.session) throw Error(expired);
  const proof = data.session.access_token;
  if (request.purpose === "verify") {
    await account("verify", { proof });
    return { verified: true as const };
  }
  return {
    verified: false as const,
    proof,
    username: String(request.username),
  };
}
