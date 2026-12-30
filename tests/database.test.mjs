import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const migration = new URL(
  "../supabase/migrations/20261226141918_cinema_reporting.sql",
  import.meta.url,
);
const user = crypto.randomUUID(),
  other = crypto.randomUUID();
const assignment = crypto.randomUUID(),
  second = crypto.randomUUID();
const path = user + "/" + crypto.randomUUID() + ".jpg";

test("Cinema reporting against PostgreSQL with Supabase auth and storage stubs", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    insert into auth.users values ('${user}'), ('${other}');
    create function auth.uid() returns uuid language sql stable as $$
      select current_setting('request.jwt.claim.sub', true)::uuid
    $$;
    create schema storage;
    create table storage.objects(bucket_id text, name text);
    alter table storage.objects enable row level security;
    create table storage.buckets(id text, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    grant usage on schema auth, storage to anon, authenticated;
    grant all on storage.objects to authenticated;
    alter default privileges in schema public grant all on tables to anon,authenticated;
  `);
  await db.exec(await readFile(migration, "utf8"));
  await db.exec(
    await readFile(
      new URL("20261226142102_index_report_ownership.sql", migration),
      "utf8",
    ),
  );

  await db.exec(
    await readFile(
      new URL("20261226170618_count_all_ticket_rows.sql", migration),
      "utf8",
    ),
  );
  await db.exec(
    await readFile(
      new URL("20261228043942_reviewed_gross.sql", migration),
      "utf8",
    ),
  );
  await db.exec(
    await readFile(
      new URL("20261229050056_delete_archived_movie.sql", migration),
      "utf8",
    ),
  );
  await db.exec(
    await readFile(
      new URL("20261229061043_paid_admissions.sql", migration),
      "utf8",
    ),
  );
  const login = (id) =>
    db.exec(`set role authenticated; set request.jwt.claim.sub = '${id}'`);
  const query = async (sql, args = []) => (await db.query(sql, args)).rows;
  await db.exec(
    await readFile(
      new URL("20261229103349_sheet_links.sql", migration),
      "utf8",
    ),
  );
  await login(user);
  await query(
    "insert into sheet_links(owner,book,tabs) values(auth.uid(),'examplebook','{}')",
  );
  await db.exec("reset role");
  await db.exec(
    await readFile(
      new URL("20261229160336_workbook_layout_version.sql", migration),
      "utf8",
    ),
  );
  await db.exec(
    await readFile(
      new URL("20261230041100_queue_movie_tab.sql", migration),
      "utf8",
    ),
  );
  await login(user);
  assert.deepEqual(await query("select layout_version from sheet_links"), [
    { layout_version: 0 },
  ]);
  await query("update sheet_links set layout_version=3,version=version+1");
  await assert.rejects(
    query(
      "insert into sheet_config(client_id) values('123-test.apps.googleusercontent.com')",
    ),
  );
  await login(other);
  assert.deepEqual(await query("select * from sheet_links"), []);
  assert.deepEqual(await query("delete from sheet_links returning owner"), []);
  await assert.rejects(
    query(
      "insert into sheet_links(owner,book,tabs) values($1,'anotherbook','{}')",
      [user],
    ),
  );
  await db.exec("reset role");
  const save = async (report) =>
    (
      await query("select public.save_report($1) id", [JSON.stringify(report)])
    )[0].id;
  const draft = {
    id: crypto.randomUUID(),
    version: 0,
    assignment_id: assignment,
    date: "2026-12-25",
    price: 299,
    adm: 299,
    sr_discount: 20,
    pwd_discount: 20,
    r: 390,
    sr: 37,
    pwd: 14,
    admissions: 441,
    screens: 4,
    verified: true,
    voided: false,
    specials: [],
    path,
    official: 128809.2,
    gross: 0,
  };
  await login(user);
  await db.exec(`
    insert into public.profiles(checker) values ('A');
    insert into public.movie_assignments(id,title,mall,cinema,format,checker,price,start_date)
    values ('${assignment}','Movie','Mall','2','2D','A',299,'2026-12-25'),
           ('${second}','Movie','Mall','2','2D','A',299,'2026-12-25');
    insert into storage.objects values ('printouts','${path}');
  `);

  await t.test(
    "derives figures, retries idempotently and keeps assignments independent",
    async () => {
      assert.equal(await save(draft), draft.id);
      assert.equal(await save(draft), draft.id);
      const [row] = await query(
        "select gross,round(tax,2) tax,round(net,2) net,version from daily_reports",
      );
      assert.deepEqual(
        [+row.gross, +row.tax, +row.net, row.version],
        [128809.2, 11709.93, 117099.27, 1],
      );
      await assert.rejects(
        save({ ...draft, id: crypto.randomUUID(), path: null }),
        /unique constraint/,
      );
      await save({
        ...draft,
        id: crypto.randomUUID(),
        assignment_id: second,
        path: null,
      });
      assert.equal((await query("select * from daily_reports")).length, 2);
    },
  );

  await t.test(
    "rejects invalid, unverified and inconsistent entries",
    async () => {
      const data = { ...draft, version: 1 };
      for (const changes of [
        { adm: 300 },
        { verified: false },
        { admissions: 440 },
        { r: 1.5 },
        { r: -1, admissions: 50, official: null },
        { official: 100 },
        { path: user + "/" + crypto.randomUUID() },
      ]) {
        await assert.rejects(save({ ...data, ...changes }));
      }
      await assert.rejects(
        save({
          ...data,
          official: null,
          specials: [{ name: "bad", qty: -1, price: 10, included: false }],
        }),
        /check constraint|paid admissions/,
      );
      assert.equal((await query("select * from printout_images")).length, 1);
      assert.equal((await query("select * from audit_logs")).length, 2);
      await assert.rejects(
        query("update daily_reports set r=0"),
        /permission denied/,
      );
      await assert.rejects(
        query("delete from audit_logs"),
        /permission denied/,
      );
    },
  );

  await t.test(
    "preserves prices, corrects special passes atomically, rejects stale edits and restores voids",
    async () => {
      await query(
        "update movie_assignments set price=300 where id=$1 and version=1",
        [assignment],
      );
      assert.equal(
        (
          await query("select version from movie_assignments where id=$1", [
            assignment,
          ])
        )[0].version,
        2,
      );
      await assert.rejects(
        save({ ...draft, version: 1, price: 300, adm: 300 }),
        /Historical/,
      );
      const edit = {
        ...draft,
        version: 1,
        ack: true,
        admissions: 444,
        paid_only: true,
        specials: [
          { name: "Free pass", qty: 2, price: 0, included: false },
          { name: "MTRCB", qty: 1, price: 10, included: false },
          { name: "Already included", qty: 2, price: 10, included: true },
        ],
      };
      await assert.rejects(
        save({ ...edit, admissions: 441 }),
        /paid admissions/,
      );
      await assert.rejects(
        save({ ...edit, admissions: 446 }),
        /paid admissions/,
      );
      await save(edit);
      assert.equal(
        (
          await query("select admissions from daily_reports where id=$1", [
            draft.id,
          ])
        )[0].admissions,
        444,
      );
      await assert.rejects(save({ ...edit, voided: true }), /changed/);
      assert.equal(
        +(
          await query("select gross from daily_reports where id=$1", [draft.id])
        )[0].gross,
        128819.2,
      );
      // A pre-update offline save sends all admissions. Normalize it on write.
      await save({
        ...edit,
        paid_only: undefined,
        admissions: 446,
        version: 2,
        voided: true,
      });
      assert.equal(
        (
          await query("select admissions from daily_reports where id=$1", [
            draft.id,
          ])
        )[0].admissions,
        444,
      );
      await save({ ...edit, version: 3, voided: false });
      const history = await query(
        "select snapshot from audit_logs where report_id=$1 order by version",
        [draft.id],
      );
      assert.deepEqual(
        history.map((h) => h.snapshot.voided),
        [false, false, true, false],
      );
      assert.equal((await query("select * from special_tickets")).length, 3);
    },
  );

  await t.test(
    "reviewed gross overrides ticket sales only after acknowledgement",
    async () => {
      const report = {
        ...draft,
        id: crypto.randomUUID(),
        assignment_id: second,
        date: "2026-12-29",
        path: null,
        official: 110,
        use_official: true,
      };
      await assert.rejects(save(report), /discrepancy/);
      await save({ ...report, ack: true });
      const [row] = await query(
        "select gross, tax, net from daily_reports where id=$1",
        [report.id],
      );
      assert.deepEqual(Object.values(row).map(Number), [110, 10, 100]);
    },
  );

  await t.test(
    "delete only an owned archived movie with unchanged reports",
    async () => {
      const versions = { [draft.id]: 4 };
      const remove = (version, reports = versions) =>
        query("select public.delete_archived_movie_and_tab($1,$2,$3) photos", [
          assignment,
          version,
          JSON.stringify(reports),
        ]);
      await query(
        "update sheet_links set managed=true,tabs=jsonb_build_object($1::text,42)",
        [assignment],
      );
      await assert.rejects(remove(2), /unavailable/);
      await query("update movie_assignments set archived=true where id=$1", [
        assignment,
      ]);
      await assert.rejects(remove(2), /unavailable/);
      await assert.rejects(remove(3, {}), /Reports changed/);
      await login(other);
      await assert.rejects(remove(3), /unavailable/);
      await login(user);
      assert.equal(
        (
          await query(
            "delete from storage.objects where name=$1 returning name",
            [path],
          )
        ).length,
        0,
      );
      assert.deepEqual((await query("select tabs from sheet_links"))[0].tabs, {
        [assignment]: 42,
      });
      assert.deepEqual((await remove(3))[0].photos, [path]);
      assert.deepEqual((await query("select tabs from sheet_links"))[0].tabs, {
        ["delete:" + assignment]: 42,
      });
      assert.equal(
        (
          await query("select id from movie_assignments where id=$1", [
            assignment,
          ])
        ).length,
        0,
      );
      assert.equal(
        (
          await query("select id from daily_reports where assignment_id=$1", [
            assignment,
          ])
        ).length,
        0,
      );
      assert.equal(
        (
          await query("select report_id from audit_logs where report_id=$1", [
            draft.id,
          ])
        ).length,
        0,
      );
      assert.equal(
        (
          await query(
            "delete from storage.objects where name=$1 returning name",
            [path],
          )
        ).length,
        1,
      );
      assert.ok(
        (
          await query("select id from daily_reports where assignment_id=$1", [
            second,
          ])
        ).length,
      );
    },
  );

  await t.test(
    "isolates users across every table, the RPC and Storage",
    async () => {
      await login(other);
      for (const table of [
        "profiles",
        "movie_assignments",
        "daily_reports",
        "special_tickets",
        "printout_images",
        "audit_logs",
        "storage.objects",
      ]) {
        assert.deepEqual(await query("select * from " + table), []);
      }
      assert.deepEqual(
        await query("update movie_assignments set price=10 returning *"),
        [],
      );
      await assert.rejects(
        query("insert into profiles(user_id) values ($1)", [user]),
        /row-level security/,
      );
      await assert.rejects(
        query("insert into storage.objects values ('printouts',$1)", [path]),
        /row-level security/,
      );
      await assert.rejects(save(draft), /unavailable/);
      const [own] = await query(
        "insert into movie_assignments(title,mall,cinema,format,checker,price) values ('Test','Mall','2','2D','B',299) returning id",
      );
      await assert.rejects(
        save({ ...draft, assignment_id: own.id, id: crypto.randomUUID() }),
        /private folder/,
      );
      await db.exec("reset role; set role anon");
      await assert.rejects(save(draft), /permission denied/);
      await assert.rejects(
        query("select * from daily_reports"),
        /permission denied/,
      );
    },
  );
});
