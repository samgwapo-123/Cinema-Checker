import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("only the sync service can use a grant and unlinking erases the credential", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const id = crypto.randomUUID();
  await db.exec(`
 create role service_role;
 create role authenticated;
 create role anon;
 create schema vault;
 create table vault.secrets(id uuid primary key default gen_random_uuid(),decrypted_secret text);
 create view vault.decrypted_secrets as select * from vault.secrets;
 create function vault.create_secret(text) returns uuid language sql as $$
 insert into vault.secrets(decrypted_secret)values($1) returning id $$;
 create table public.sheet_links(owner uuid primary key,book text,managed boolean);
 insert into public.sheet_links values('${id}','simulatedbook',true);`);
  const dir = new URL("../supabase/migrations/", import.meta.url);
  await db.exec(
    await readFile(
      new URL(
        (await readdir(dir)).find((n) => n.endsWith("_google_sync_grants.sql")),
        dir,
      ),
      "utf8",
    ),
  );
  const read = `select sheet_grant_get('${id}','simulatedbook') as credential`;
  const write = `select sheet_grant_set('${id}','simulatedbook','sample')`;
  for (const role of ["anon", "authenticated"]) {
    await db.exec("set role " + role);
    await assert.rejects(db.query(read), /permission denied/);
    await assert.rejects(db.query(write), /permission denied/);
  }
  await db.exec("set role service_role");
  await db.query(write);
  assert.equal((await db.query(read)).rows[0].credential, "sample");
  assert.equal(
    (await db.query(read.replace(id, crypto.randomUUID()))).rows[0].credential,
    null,
  );
  await assert.rejects(
    db.query(write.replace("simulatedbook", "other")),
    /Workbook link changed/,
  );
  await db.exec("reset role; update public.sheet_links set book='anotherbook'");
  assert.equal((await db.query("select * from vault.secrets")).rows.length, 0);
  await db.query(write.replace("simulatedbook", "anotherbook"));
  await db.exec("delete from public.sheet_links");
  assert.equal((await db.query("select * from vault.secrets")).rows.length, 0);
});
