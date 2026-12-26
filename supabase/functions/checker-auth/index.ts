import { createClient } from "npm:@supabase/supabase-js@2.121.0";
const url = Deno.env.get("SUPABASE_URL")!;
const options = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
};
const admin = createClient(
  url,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  options,
);
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const result = (data: unknown, status = 200) =>
  Response.json(data, { status, headers });
const fail = (error: string, status = 400) => result({ error }, status);
const invalid = "Check your username and password and try again.";
const denied =
  "That recovery method did not work. Check the details or use another code.";
const account = () => admin.from("checker_accounts");
async function hash(input: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
async function makeCodes() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const codes = Array.from({ length: 4 }, () =>
    Array.from(
      crypto.getRandomValues(new Uint8Array(20)),
      (b) => alphabet[b % 32],
    ).join(""),
  );
  return {
    display: codes.map((c) => c.match(/.{4}/g)!.join("-")),
    hashes: await Promise.all(codes.map(hash)),
  };
}
async function allowed(key: string, maximum: number) {
  const { data, error } = await admin.rpc("checker_attempt", {
    key_hash: await hash(key),
    maximum,
  });
  if (error) throw error;
  return data === true;
}
async function authenticate(id: string, password: string) {
  const {
    data: { user },
  } = await admin.auth.admin.getUserById(id);
  if (!user?.email) return null;
  const client = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, options);
  const { data, error } = await client.auth.signInWithPassword({
    email: user.email,
    password,
  });
  if (error || data.user?.id !== id || !data.session) return null;
  return {
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
  };
}
// A password session for the contact address is never proof of mailbox access.
async function mailbox(token: string, email: string) {
  if (!token) return null;
  const {
    data: { user },
    error,
  } = await admin.auth.getUser(token);
  if (error || !user?.email_confirmed_at || user.email?.toLowerCase() !== email)
    return null;
  const payload = JSON.parse(
    atob(token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/")),
  );
  const otp = payload.amr?.find(
    (x: { method: string }) => x.method === "otp" || x.method === "magiclink",
  );
  if (
    !otp ||
    !Number.isFinite(otp.timestamp) ||
    Date.now() - otp.timestamp * 1000 > 900000
  )
    return null;
  return { id: user.id, at: new Date(otp.timestamp * 1000).toISOString() };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return fail("POST required", 405);
  try {
    const raw = await req.text();
    if (raw.length > 16000) return fail("Request too large.");
    const input = JSON.parse(raw);
    const field = (key: string): string =>
      typeof input?.[key] === "string" ? input[key] : "";
    const action = field("action"),
      username = field("username").trim().toLowerCase(),
      password = field("password");
    const email = field("email").trim().toLowerCase();
    const validEmail =
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
      email.length <= 254 &&
      !email.endsWith(".invalid");
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const retry = () =>
      fail("Too many attempts. Wait 10 minutes and try again.", 429);
    if (!(await allowed("ip:" + ip, 100))) return retry();
    if (["register", "login", "reset"].includes(action)) {
      if (!/^[a-z0-9][a-z0-9_.-]{2,29}$/.test(username))
        return fail(
          "Use 3–30 letters, numbers, dots, underscores or hyphens. Start with a letter or number.",
        );
      if (!(await allowed(action + ":" + username, 12))) return retry();
      if (!password || password.length > 128)
        return fail("Enter your password.");
      if (
        action !== "login" &&
        (password.length < 10 || new TextEncoder().encode(password).length > 72)
      )
        return fail(
          "Use at least 10 characters and at most 72 bytes for your password.",
        );
      const { data: record, error } = await account()
        .select("user_id,recovery_email,verified_contact")
        .eq("username", username)
        .maybeSingle();
      if (error) throw error;
      if (action === "register") {
        if (!validEmail) return fail("Enter a valid recovery email.");
        if (record) return fail("That username is taken. Choose another.");
        if (!(await allowed("signup:" + ip, 10))) return retry();
        const codes = await makeCodes();
        // Only the random, non-deliverable Auth alias is confirmed here.
        const {
          data: { user },
          error: creation,
        } = await admin.auth.admin.createUser({
          email: crypto.randomUUID() + "@checker.invalid",
          email_confirm: true,
          password,
        });
        if (creation || !user)
          return fail(
            "Could not create the account. Try a different password.",
          );
        const { error: insert } = await account().insert({
          user_id: user.id,
          username,
          recovery_email: email,
          code_hashes: codes.hashes,
        });
        if (insert) {
          await admin.auth.admin.deleteUser(user.id);
          if (insert.code === "23505")
            return fail("That username is taken. Choose another.");
          throw insert;
        }
        return result({ codes: codes.display });
      }
      if (action === "login") {
        const session =
          record && (await authenticate(record.user_id, password));
        return session ? result({ session }) : fail(invalid, 401);
      }
      if (!record) return fail(denied);
      const code = field("code").toUpperCase().replace(/[\s-]/g, "");
      const contact =
        record.verified_contact &&
        (await mailbox(field("proof"), record.recovery_email));
      if (!contact && !/^[A-Z2-9]{20}$/.test(code)) return fail(denied);
      const codes = await makeCodes();
      const { data: spent, error: claim } = await admin.rpc("checker_recover", {
        target: record.user_id,
        code_hash: code ? await hash(code) : null,
        contact: contact?.id ?? null,
        proof_at: contact?.at ?? null,
        replacement: codes.hashes,
      });
      if (claim) throw claim;
      if (!spent) return fail(denied);
      const { error: reset } = await admin.auth.admin.updateUserById(
        record.user_id,
        { password },
      );
      if (reset)
        return result({
          codes: codes.display,
          warning:
            "Password unchanged. Save these replacement codes and try a different password.",
        });
      return result({ codes: codes.display });
    }
    const token = req.headers.get("authorization")?.replace(/^Bearer /i, "");
    if (!token) return fail("Please sign in again.", 401);
    const {
      data: { user },
      error: authError,
    } = await admin.auth.getUser(token);
    if (authError || !user) return fail("Please sign in again.", 401);
    const { data: profile, error } = await account()
      .select("username,recovery_email,verified_contact")
      .eq("user_id", user.id)
      .single();
    if (error || !profile)
      return fail("Sign in with your checker username.", 403);
    if (action === "profile")
      return result({
        username: profile.username,
        email: profile.recovery_email,
        verified: !!profile.verified_contact,
      });
    if (action === "verify") {
      const proof = await mailbox(field("proof"), profile.recovery_email);
      if (!proof || proof.id === user.id)
        return fail("Open a new email link for this address.");
      const { error } = await account()
        .update({
          verified_contact: proof.id,
          last_proof_at: new Date().toISOString(),
        })
        .eq("user_id", user.id)
        .eq("recovery_email", profile.recovery_email)
        .select("user_id")
        .single();
      if (error)
        return fail(
          "Unable to verify this address. Check whether it is already in use.",
        );
      return result({ verified: true });
    }
    if (!["codes", "email"].includes(action)) return fail("Unknown operation.");
    if (!(await allowed("confirm:" + user.id, 8))) return retry();
    if (!password || !(await authenticate(user.id, password)))
      return fail("Check your current password.");
    if (action === "email") {
      if (!validEmail) return fail("Enter a valid recovery email.");
      const { error } = await account()
        .update({
          recovery_email: email,
          verified_contact: null,
          last_proof_at: new Date().toISOString(),
        })
        .eq("user_id", user.id);
      if (error) throw error;
      return result({ updated: true });
    }
    const codes = await makeCodes();
    const { error: change } = await account()
      .update({ code_hashes: codes.hashes })
      .eq("user_id", user.id);
    if (change) throw change;
    return result({ codes: codes.display });
  } catch {
    return fail("Could not complete that request. Please try again.", 503);
  }
});
