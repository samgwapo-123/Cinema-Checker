// Opt-in integration test. Use only disposable QA users, never a checker account.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { cumulative, money } from "../src/domain.ts";
const env = process.env;
const client = () =>
  createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
async function ok(req) {
  const { data, error } = await req;
  if (error) throw new Error(error.message);
  return data;
}
async function login(letter) {
  const username = env["QA_" + letter];
  assert.match(username, /^qa_[a-f0-9]{8}$/);
  const db = client();
  const { session } = await ok(
    db.functions.invoke("checker-auth", {
      body: {
        action: "login",
        username,
        password: env["QA_PASS_" + letter],
      },
    }),
  );
  await ok(db.auth.setSession(session));
  const profile = await ok(
    db.functions.invoke("checker-auth", { body: { action: "profile" } }),
  );
  assert.equal(profile.email, username + "@example.com");
  return db;
}
const a = await login("A"),
  b = await login("B");
const owner = (await ok(b.auth.getUser())).user.id;
assert.notEqual(owner, (await ok(a.auth.getUser())).user.id);
assert.match(env.QA_FILE, /^[a-f0-9-]{36}$/);
const path = owner + "/" + env.QA_FILE + ".png";
const storage = (db) => db.storage.from("printouts");
const anon = client();
assert.ok((await anon.from("daily_reports").select("id")).error);
const movies = await ok(
  b
    .from("movie_assignments")
    .insert(
      ["Test Alpha", "Test Beta"].map((title) => ({
        title,
        mall: "QA Hall",
        cinema: "1",
        format: "2D",
        checker: "QA",
        price: 300,
        start_date: "2026-12-01",
      })),
    )
    .select(),
);
const m = movies[0];
const png = await readFile(new URL("../public/icon192.png", import.meta.url));
if (!(await storage(b).download(path)).data)
  await ok(storage(b).upload(path, png, { contentType: "image/png" }));
assert.deepEqual(
  Buffer.from(await (await ok(storage(b).download(path))).arrayBuffer()),
  png,
);
for (const db of [a, anon]) assert.ok((await storage(db).download(path)).error);
assert.ok(
  (
    await storage(a).upload(owner + "/" + crypto.randomUUID() + ".png", png, {
      contentType: "image/png",
    })
  ).error,
);
console.log("Auth, anonymous restrictions and private image round trip passed");
const call = (db, payload) => db.rpc("save_report", { payload });
const row = {
  id: crypto.randomUUID(),
  assignment_id: m.id,
  date: "2026-12-01",
  adm: 300,
  price: 300,
  sr_discount: 20,
  pwd_discount: 20,
  r: 10,
  sr: 2,
  pwd: 1,
  admissions: 14,
  official: 3730,
  screens: 4,
  version: 0,
  verified: true,
  voided: false,
  path,
  specials: [
    { name: "QA pass", price: 10, qty: 1, included: false },
    { name: "QA included", price: 10, qty: 1, included: true },
  ],
};
for (const patch of [
  { verified: false },
  { official: 10 },
  { adm: 5 },
  { r: -1 },
]) {
  assert.ok((await call(b, { ...row, ...patch })).error);
}
assert.equal(await ok(call(b, row)), row.id);
assert.equal(await ok(call(b, row)), row.id);
assert.ok(
  (await call(b, { ...row, id: crypto.randomUUID(), path: null })).error,
);
const load = () =>
  ok(
    b
      .from("daily_reports")
      .select(
        "*,specials:special_tickets(name,price,qty,included),images:printout_images(path)",
      )
      .eq("assignment_id", m.id)
      .order("date"),
  );
let records = await load();
assert.equal(records.length, 1);
assert.equal(records[0].gross, 3730);
assert.equal(records[0].images?.[0]?.path ?? records[0].images?.path, path);
assert.equal(records[0].specials.length, 2);
assert.equal(money(records[0].net), "3,390.91");
assert.equal(money(records[0].tax), "339.09");
for (const table of [
  "movie_assignments",
  "daily_reports",
  "special_tickets",
  "audit_logs",
  "printout_images",
  "profiles",
]) {
  assert.deepEqual(
    await ok(a.from(table).select("*").eq("user_id", owner)),
    [],
  );
}
assert.ok((await call(a, { ...row, version: 1 })).error);
assert.deepEqual(
  await ok(
    a
      .from("movie_assignments")
      .update({ title: "Denied" })
      .eq("id", m.id)
      .select(),
  ),
  [],
);
assert.ok(
  (await b.from("daily_reports").update({ gross: 0 }).eq("id", row.id)).error,
);
console.log(
  "Financial rules, pass inclusion, duplicate prevention, RLS and write protection passed",
);
const later = {
  ...row,
  id: crypto.randomUUID(),
  date: "2026-12-02",
  path: null,
  specials: [],
  official: 3720,
  admissions: 13,
};
await ok(call(b, later));
await ok(
  call(b, { ...later, id: crypto.randomUUID(), assignment_id: movies[1].id }),
);
const attempts = await Promise.all(
  [11, 12].map((r) =>
    call(b, {
      ...row,
      r,
      admissions: r + 4,
      official: 3730 + (r - 10) * 300,
      version: 1,
    }),
  ),
);
assert.equal(attempts.filter((x) => !x.error).length, 1);
assert.match(attempts.find((x) => x.error).error.message, /changed/);
records = await load();
assert.equal(records.length, 2);
const first = records[0];
assert.equal(first.version, 2);
const total = cumulative(records, m.id, later.date);
assert.equal(total.gross.toNumber(), first.gross + 3720);
assert.equal(total.admissions, first.admissions + 13);
await ok(call(b, { ...later, version: 1, voided: true }));
assert.equal(
  cumulative(await load(), m.id, later.date).admissions,
  first.admissions,
);
await ok(call(b, { ...later, version: 2, voided: false }));
assert.equal(
  (await ok(b.from("audit_logs").select("version").eq("report_id", later.id)))
    .length,
  3,
);
for (const archived of [true, false]) {
  const updated = await ok(
    b
      .from("movie_assignments")
      .update({ archived, price: 400 })
      .eq("id", m.id)
      .eq("version", archived ? 1 : 2)
      .select()
      .single(),
  );
  assert.equal(updated.archived, archived);
}
assert.equal((await load())[0].price, 300);
assert.equal(
  (
    await ok(
      b.from("daily_reports").select("id").eq("assignment_id", movies[1].id),
    )
  ).length,
  1,
);
console.log(
  "Concurrent edits, audit, void/restore, totals, pricing history and assignment separation passed",
);
await Promise.all([a, b].map((db) => db.auth.signOut({ scope: "local" })));
