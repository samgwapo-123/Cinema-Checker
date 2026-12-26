import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
const env = process.env;
const client = createClient(
  env.VITE_SUPABASE_URL,
  env.VITE_SUPABASE_PUBLISHABLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
const username = env.QA_B,
  password = env.QA_PASS_B,
  email = username + "@example.com";
assert.match(username, /^qa_[a-f0-9]{8}$/);
async function call(action, fields = {}, status = 200) {
  const { data, error } = await client.functions.invoke("checker-auth", {
    body: { action, ...fields },
  });
  if (error) {
    if (error.context?.status !== status)
      throw Error(
        action +
          " " +
          (error.context?.status ?? "network failure") +
          " " +
          (await error.context?.json())?.error,
      );
    return;
  }
  assert.equal(status, 200, action + " should have been rejected");
  return data;
}
await call("profile", {}, 401);
const { codes } = await call("register", { username, password, email });
assert.equal(new Set(codes).size, 4);
await call(
  "register",
  { username: username.toUpperCase(), password, email },
  400,
);
await call("login", { username, password: "not-the-password" }, 401);
const { session } = await call("login", {
  username: username.toUpperCase(),
  password,
});
assert.ok(!(await client.auth.setSession(session)).error);
const profile = await call("profile");
assert.equal(profile.email, email);
assert.equal(profile.verified, false);
assert.ok((await client.from("checker_accounts").select("*")).error);
assert.ok(
  (await client.rpc("checker_attempt", { key_hash: "blocked", maximum: 5 }))
    .error,
);
await call("verify", { proof: session.access_token }, 400);
await call("email", { email, password: "wrong-password" }, 400);
await call("email", { email, password });
console.log(
  "Username uniqueness, password login, profile and unverified email safeguards passed",
);
const replacement = (await call("codes", { password })).codes;
await client.auth.signOut();
const updated = crypto.randomUUID();
await call("reset", { username, password: updated, code: codes[0] }, 400);
await call(
  "reset",
  { username, password: updated, proof: session.access_token },
  400,
);
const after = await call("reset", {
  username,
  password: updated,
  code: replacement[0].toLowerCase().replaceAll("-", " "),
});
assert.equal(after.codes.length, 4);
await call("reset", { username, password, code: replacement[0] }, 400);
await call("login", { username, password }, 401);
await call("login", { username, password: updated });
await call("reset", { username, password, code: after.codes[0] });
await call("login", { username, password });
console.log(
  "Code regeneration, single use, password replacement and login passed",
);
