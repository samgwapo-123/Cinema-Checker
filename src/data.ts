import { createClient } from "@supabase/supabase-js";
import { ticketCount, type Movie, type Report } from "./domain";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const configured = Boolean(url && key);
// Email proof links use a separate PKCE client and must never replace the checker session.
export const db = configured
  ? createClient(url, key, { auth: { detectSessionInUrl: false } })
  : null!;

export async function loadLedger() {
  const movies: Movie[] = [];
  const rows: Report[] = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await db
      .from("movie_assignments")
      .select(
        "id,title,mall,cinema,format,checker,price,sr_discount,pwd_discount,start_date,end_date,archived,version",
      )
      .order("start_date", { ascending: false })
      .order("id")
      .range(start, start + 499);
    if (error) throw error;
    movies.push(...(data as Movie[]));
    if (data.length < 500) break;
  }
  for (let start = 0; ; start += 500) {
    const { data, error } = await db
      .from("daily_reports")
      .select(
        "*,specials:special_tickets(name,price,qty,included),images:printout_images(path)",
      )
      .order("date")
      .order("id")
      .range(start, start + 499);
    if (error) throw error;
    for (const { images, ...row } of data)
      rows.push({
        ...row,
        path: images?.[0]?.path ?? images?.path ?? null,
      } as Report);
    if (data.length < 500) break;
  }
  return { movies, rows };
}

export async function saveMovie(movie: Movie) {
  const { id, version, ...fields } = movie;
  const table = db.from("movie_assignments");
  const query = version
    ? table.update(fields).eq("id", id).eq("version", version)
    : table.insert({ ...fields, id });
  const { error, data } = await query.select("id").maybeSingle();
  if (error) throw error;
  if (!data)
    throw Error(
      "Assignment changed on another device. Refresh before editing.",
    );
}
export async function persist(row: Report, ack: boolean) {
  const { error } = await db.rpc("save_report", {
    payload: { ...row, admissions: ticketCount(row), paid_only: true, ack },
  });
  if (error) throw error;
}
export function message(e: unknown) {
  return e && typeof e === "object" && "message" in e
    ? String(e.message)
    : "Connection failed. Try again.";
}
