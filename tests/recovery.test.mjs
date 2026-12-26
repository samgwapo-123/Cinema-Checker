import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
test("account data is server only, codes rotate and email proofs expire", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const user = crypto.randomUUID(),
    contact = crypto.randomUUID();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth;create table auth.users(id uuid primary key);
 insert into auth.users values ('${user}'),('${contact}');`);
  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/20261226162935_username_recovery.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  for (const role of ["anon", "authenticated"]) {
    await db.exec("set role " + role);
    await assert.rejects(
      db.exec("select * from public.checker_accounts"),
      /permission denied/,
    );
    await assert.rejects(
      db.exec("select public.checker_recover(null,null,null,null,null)"),
      /permission denied/,
    );
    await db.exec("reset role");
  }
  await db.exec(
    `set role service_role;insert into public.checker_accounts(user_id,username,recovery_email,code_hashes) values ('${user}','checker','test@example.com',array['first','second'])`,
  );
  async function recover(code, id, when) {
    return (
      await db.query(
        "select public.checker_recover($1,$2,$3,$4,array['replacement']) ok",
        [user, code, id, when],
      )
    ).rows[0].ok;
  }
  assert.equal(await recover(null, contact, new Date()), false);
  assert.equal(await recover("invalid", null, null), false);
  assert.equal(await recover("first", null, null), true);
  assert.equal(await recover("first", null, null), false);
  assert.equal(await recover("second", null, null), false);
  await db.query("update public.checker_accounts set verified_contact=$1", [
    contact,
  ]);
  assert.equal(
    await recover(null, contact, new Date(Date.now() - 3600000)),
    false,
  );
  await new Promise((resolve) => setTimeout(resolve, 15));
  const now = new Date();
  assert.equal(await recover(null, contact, now), true);
  assert.equal(await recover(null, contact, now), false);
  for (const expected of [true, false])
    assert.equal(
      (await db.query("select public.checker_attempt('key',1) ok")).rows[0].ok,
      expected,
    );
});
