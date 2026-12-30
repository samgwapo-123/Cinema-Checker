import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import { sheetsApi, type Links } from "../../../src/googleSheets.ts";
import type { Report, Movie } from "../../../src/domain.ts";

const origin = "https://cinema-checker.psalm-dev.workers.dev";
const url = Deno.env.get("SUPABASE_URL")!;
const secret = Deno.env.get("GOOGLE_CLIENT_SECRET");
const auth = {
  persistSession: false,
  autoRefreshToken: false,
  detectSessionInUrl: false,
};
const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth,
});
const headers = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers":
    "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers });
const problem = (error: string, status = 400) => reply({ error }, status);
const reconnect = "Reconnect Google to enable automatic sync.";

// Only a user's own authenticated ledger and linked book can be synchronized.
// Never accept caller-supplied records, workbook IDs or Google API requests.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (
    req.method !== "POST" ||
    (req.headers.has("origin") && req.headers.get("origin") !== origin)
  )
    return problem("Invalid request.", 403);
  const authorization = req.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer "))
    return problem("Sign in again.", 401);
  try {
    const db = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      auth,
      global: { headers: { Authorization: authorization } },
    });
    const {
      data: { user },
      error,
    } = await db.auth.getUser(authorization.slice(7));
    if (error || !user) return problem("Sign in again.", 401);
    const { action, code, movie } = await req.json();
    if (!["status", "connect", "sync", "read"].includes(action))
      return problem("Unknown request.");
    const { data: previous, error: linkError } = await db
      .from("sheet_links")
      .select("book,tabs,managed,version,layout_version")
      .eq("owner", user.id)
      .maybeSingle<Links>();
    if (linkError) throw linkError;
    if (previous && !previous.managed)
      return problem("Manual links are view only.");
    const params = { account_id: user.id, workbook: previous?.book || "" };
    const { data: grant, error: grantError } =
      previous && secret
        ? await admin.rpc("sheet_grant_get", params)
        : { data: null, error: null };
    if (grantError) throw grantError;
    if (action === "status")
      return reply({ configured: !!secret, connected: !!grant });
    if (!secret) return problem("Google automatic sync is not configured.");
    const connect = action === "connect";
    if (connect && (typeof code !== "string" || !code || code.length > 4096))
      return problem("Missing Google authorization.");
    if (!connect && (!previous || !grant)) return problem(reconnect);
    const { data: config } = await db
      .from("sheet_config")
      .select("client_id")
      .single();
    if (!config) return problem("Google client configuration is missing.");
    const body = new URLSearchParams({
      client_id: config.client_id,
      client_secret: secret,
    });
    if (connect) {
      body.set("grant_type", "authorization_code");
      body.set("redirect_uri", origin);
      body.set("code", code);
    } else {
      body.set("grant_type", "refresh_token");
      body.set("refresh_token", grant);
    }
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(15000),
    });
    const token = await response.json();
    if (!response.ok || !token.access_token) {
      if (token.error === "invalid_client")
        return problem(
          "The Google OAuth client ID and server secret do not match.",
        );
      if (response.status >= 500 || response.status === 429)
        return problem(
          "Google is temporarily unavailable. Retrying automatically.",
          503,
        );
      return problem(reconnect);
    }
    if (
      token.scope &&
      !token.scope
        .split(" ")
        .includes("https://www.googleapis.com/auth/drive.file")
    )
      return problem("Reconnect Google and allow file access.");
    if (connect && !token.refresh_token)
      return problem(
        "Reconnect Google and approve offline access. If needed, remove the previous Cinema Checker connection in your Google Account first.",
      );
    const api = sheetsApi(token.access_token);
    if (action === "read") {
      const id = previous?.tabs[movie];
      if (!previous || !Number.isSafeInteger(id) || id == null)
        return problem("Select a linked movie.");
      try {
        return reply({ values: (await api.read(previous.book, [id])).get(id) });
      } catch (e) {
        return sheetError(e);
      }
    }
    const movies: Movie[] = [],
      rows: Report[] = [];
    for (let start = 0; ; start += 500) {
      const { data, error } = await db
        .from("movie_assignments")
        .select("*")
        .order("start_date", { ascending: false })
        .order("id")
        .range(start, start + 499);
      if (error) throw error;
      movies.push(...data);
      if (data.length < 500) break;
    }
    if (!movies.length && !previous) return problem("Create a movie first.");
    for (let start = 0; ; start += 500) {
      const { data, error } = await db
        .from("daily_reports")
        .select("*,specials:special_tickets(name,price,qty,included)")
        .order("date")
        .order("id")
        .range(start, start + 499);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 500) break;
    }
    let next: Links;
    try {
      next = await api.sync(previous, movies, rows);
    } catch (e) {
      return sheetError(e);
    }
    if (next !== previous) {
      const table = db.from("sheet_links");
      const result = await (
        previous
          ? table
              .update(next)
              .eq("owner", user.id)
              .eq("version", previous.version)
          : table.insert({ ...next, owner: user.id })
      )
        .select("owner")
        .single();
      if (result.error)
        return problem("Workbook link changed. Refresh before syncing.");
    }
    if (connect) {
      const { error } = await admin.rpc("sheet_grant_set", {
        account_id: user.id,
        workbook: next.book,
        credential: token.refresh_token,
      });
      if (error) throw error;
    }
    return reply({ links: next });
  } catch {
    return problem(
      "Could not finish Google sync. Retrying automatically.",
      503,
    );
  }
});

function sheetError(e: unknown) {
  if (
    e instanceof Error &&
    /^(Reconnect Google|Enable Google|Google Sheets request failed|Restore |Refresh records|A ticket count)/.test(
      e.message,
    )
  )
    return problem(e.message);
  return problem("Could not reach Google Sheets. Retrying automatically.", 503);
}
