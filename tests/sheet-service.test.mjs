import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { layout } from "../src/sheetLayout.ts";

test("sheet-sync exchanges consent once, refreshes for the signed-in account and writes a later reviewed save", async (t) => {
  const bundle = await build({
    entryPoints: ["supabase/functions/sheet-sync/index.ts"],
    bundle: true,
    format: "esm",
    write: false,
    plugins: [
      {
        name: "node",
        setup(b) {
          b.onResolve({ filter: /^npm:@supabase/ }, () => ({
            path: "@supabase/supabase-js",
            external: true,
          }));
        },
      },
    ],
  });
  const { createClient } = await import("@supabase/supabase-js");
  let handler,
    grant = null,
    report = null,
    ops = [],
    exchanges = 0;
  const movie = {
    id: "movie",
    title: "Simulated",
    price: 300,
    start_date: "2026-01-01",
    version: 1,
    sr_discount: 20,
    pwd_discount: 20,
  };
  const link = {
    book: "exampleworkbook",
    managed: true,
    version: 3,
    layout_version: 3,
    tabs: { movie: 42 },
  };
  const grid = layout(movie, []).rowData.map((r) =>
    r.values.map(
      ({ userEnteredValue: v }) =>
        v?.numberValue ?? v?.formulaValue ?? v?.stringValue ?? "",
    ),
  );
  const env = {
    SUPABASE_URL: "https://simulation.invalid",
    SUPABASE_ANON_KEY: "anon",
    SUPABASE_SERVICE_ROLE_KEY: "service",
    GOOGLE_CLIENT_SECRET: "example",
  };
  const runtime = {
    env: { get: (key) => env[key] },
    serve: (fn) => {
      handler = fn;
    },
  };
  const request = async (action, token = "user") =>
    handler(
      new Request("https://simulation.invalid", {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
        body: JSON.stringify({
          action,
          code: "sample",
          book: "ignored",
          owner: "ignored",
        }),
      }),
    );
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const req = new Request(input, init),
      url = new URL(req.url),
      path = url.pathname;
    if (path === "/auth/v1/user")
      return req.headers.get("authorization") === "Bearer user"
        ? Response.json({ id: "owner" })
        : Response.json({ message: "denied" }, { status: 401 });
    if (url.hostname === "oauth2.googleapis.com") {
      const params = new URLSearchParams(await req.text());
      exchanges++;
      if (params.get("grant_type") === "authorization_code")
        return Response.json({
          access_token: "short",
          refresh_token: "lasting",
        });
      assert.equal(params.get("refresh_token"), "lasting");
      return Response.json({ access_token: "fresh" });
    }
    if (url.hostname === "sheets.googleapis.com") {
      assert.ok(path.includes("/exampleworkbook"));
      if (path.endsWith("batchGetByDataFilter"))
        return Response.json({
          valueRanges: [
            {
              dataFilters: [{ gridRange: { sheetId: 42 } }],
              valueRange: { values: grid },
            },
          ],
        });
      assert.equal(req.headers.get("authorization"), "Bearer fresh");
      ops = (await req.json()).requests;
      return Response.json({});
    }
    if (path.includes("/rpc/")) {
      assert.equal(req.headers.get("authorization"), "Bearer service");
      const params = await req.json();
      assert.equal(params.account_id, "owner");
      assert.equal(params.workbook, link.book);
      if (path.endsWith("_set")) grant = params.credential;
      return Response.json(grant);
    }
    assert.equal(req.headers.get("authorization"), "Bearer user");
    if (path.endsWith("/sheet_links")) return Response.json([link]);
    if (path.endsWith("/sheet_config"))
      return Response.json({ client_id: "test" });
    if (path.endsWith("/movie_assignments")) return Response.json([movie]);
    if (path.endsWith("/daily_reports"))
      return Response.json(report ? [report] : []);
    throw Error("Unexpected route " + path);
  });
  const source = bundle.outputFiles[0].text.replace(
    /^import .* from "@supabase\/supabase-js";/m,
    "",
  );
  new Function("Deno", "createClient", source)(runtime, createClient);
  assert.equal((await request("sync", "invalid")).status, 401);
  assert.equal((await request("sync")).status, 400);
  assert.equal(exchanges, 0);
  const connected = await request("connect");
  assert.deepEqual(await connected.json(), { links: link });
  assert.equal(grant, "lasting");
  report = {
    ...movie,
    id: "saved",
    assignment_id: movie.id,
    date: movie.start_date,
    verified: true,
    r: 10,
    sr: 2,
    pwd: 1,
    screens: 3,
    specials: [],
  };
  assert.deepEqual(await (await request("sync")).json(), { links: link });
  assert.equal(exchanges, 2);
  assert.equal(ops.length, 5);
  assert.equal(
    ops[0].updateCells.rows[0].values[0].userEnteredValue.numberValue,
    10,
  );
});
