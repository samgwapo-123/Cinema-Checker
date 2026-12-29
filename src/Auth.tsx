import { useEffect, useState, type ReactNode } from "react";
import { Clapperboard } from "lucide-react";
import { configured, db, message } from "./data";
import { account, login, sendLink, finishLink, type Backup } from "./account";
import { Codes, Password } from "./Profile";
import { Install, OfflineAssets } from "./Install";
import { deviceAccount } from "./offline";

const titles = {
  login: "Log In",
  register: "Create account",
  code: "Reset password",
  email: "Send reset link",
  reset: "Save new password",
};
type Screen = keyof typeof titles;
export default function Auth({
  children,
}: {
  children: (user: { id: string }) => ReactNode;
}) {
  const [user, setUser] = useState<{ id: string } | null | undefined>(() => {
    const id = !navigator.onLine && localStorage.getItem(deviceAccount);
    return id ? { id } : navigator.onLine ? undefined : null;
  });
  const [screen, change] = useState<Screen>("login");
  const [username, name] = useState("");
  const [busy, lock] = useState(false);
  const [notice, tell] = useState("");
  const [backup, save] = useState<Backup>();
  const [proof, setProof] = useState("");
  const [opening, wait] = useState(true);
  const [banner, announce] = useState("");
  useEffect(() => {
    if (!configured) return;
    const { data } = db.auth.onAuthStateChange((event, s) => {
      // The remembered ID selects local records only. Server writes still require
      // a matching Supabase session, even after a long period without internet.
      if (event === "SIGNED_OUT") localStorage.removeItem(deviceAccount);
      if (s?.user) localStorage.setItem(deviceAccount, s.user.id);
      if (!s && !navigator.onLine && event === "INITIAL_SESSION") return;
      setUser(s?.user ?? null);
    });
    finishLink()
      .then((link) => {
        if (link?.verified)
          announce(
            "Email verified. You can now use it to reset your password.",
          );
        else if (link) {
          setProof(link.proof);
          name(link.username);
          change("reset");
        }
      })
      .catch((e) => announce(message(e)))
      .finally(() => wait(false));
    return () => data.subscription.unsubscribe();
  }, []);
  const bannerUI = banner && (
    <button className="account-banner" onClick={() => announce("")}>
      {banner} · Close
    </button>
  );
  if (user && !opening && screen !== "reset" && !backup)
    return (
      <>
        {bannerUI}
        {children(user)}
      </>
    );
  function go(next: Screen) {
    change(next);
    tell("");
    setProof("");
    announce("");
  }
  const fresh =
    screen === "register" || screen === "code" || screen === "reset";
  async function submit(fields: FormData) {
    lock(true);
    tell("");
    const password = String(fields.get("password") ?? "");
    const email = String(fields.get("email") ?? "");
    try {
      if (screen === "login") await login(username, password);
      else if (screen === "email") {
        await sendLink("reset", username, email);
        tell(
          "If your email is verified, open the link in this browser to choose a new password.",
        );
      } else {
        if (password !== fields.get("repeat"))
          throw Error("The two passwords do not match. Enter them again.");
        const reply =
          screen === "register"
            ? await account<Backup>("register", { username, password, email })
            : await account<Backup>("reset", {
                username,
                password,
                proof,
                code: String(fields.get("code") ?? ""),
              });
        save(reply);
      }
    } catch (e) {
      tell(message(e));
    } finally {
      lock(false);
    }
  }
  return (
    <main className="login">
      {!opening && screen === "login" && !backup && (
        <>
          <Install />
          {user === null && !localStorage.getItem(deviceAccount) && (
            <OfflineAssets login home={!busy && !username} />
          )}
        </>
      )}
      <section>
        {bannerUI}
        <Clapperboard size={44} className="mx-auto" />
        <h1>Cinema Checker</h1>
        {screen === "login" && !backup && (
          <p className="intro">
            Scan a cinema printout or enter ticket sales. Check daily totals and
            prepare a closing report for each movie.
          </p>
        )}
        {!configured ? (
          <article>
            Connect Supabase using .env.local, then restart Vite.
          </article>
        ) : opening || user === undefined ? (
          "Checking session…"
        ) : backup ? (
          <Codes
            username={username}
            backup={backup}
            done={() => {
              save(undefined);
              go("login");
              tell("Log in with your username and password.");
            }}
          />
        ) : (
          <form
            key={screen}
            onSubmit={(e) => {
              e.preventDefault();
              void submit(new FormData(e.currentTarget));
            }}
          >
            {screen !== "login" && (
              <h2>
                {screen === "email"
                  ? "Reset by email"
                  : screen === "code"
                    ? "Use a recovery code"
                    : titles[screen]}
              </h2>
            )}
            <label>
              Username
              <input
                aria-label="Username"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={username}
                onChange={(e) => name(e.target.value)}
                readOnly={screen === "reset"}
                required
                maxLength={30}
              />
              {screen === "register" && (
                <span className="hint">
                  Use 3–30 letters or numbers. Dots, underscores and hyphens are
                  also allowed.
                </span>
              )}
            </label>
            {(screen === "register" || screen === "email") && (
              <label>
                Recovery email
                <input
                  aria-label="Recovery email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                />
                <span className="hint">
                  {screen === "register"
                    ? "For forgotten passwords. You can verify it later in Settings."
                    : "Use the address you verified in Settings."}
                </span>
              </label>
            )}
            {screen === "code" && (
              <label>
                Recovery code
                <input
                  aria-label="Recovery code"
                  name="code"
                  required
                  autoComplete="off"
                  placeholder="Enter one saved code"
                />
              </label>
            )}
            {screen !== "email" && (
              <Password
                fresh={fresh}
                label={fresh ? "New password" : "Password"}
              />
            )}
            {fresh && (
              <label>
                Repeat new password
                <input
                  required
                  type="password"
                  name="repeat"
                  autoComplete="new-password"
                />
              </label>
            )}
            {notice && <div role="status">{notice}</div>}
            <button disabled={busy} className="primary">
              {busy ? "Please wait…" : titles[screen]}
            </button>
            {screen === "login" ? (
              <>
                <button
                  type="button"
                  className="plain"
                  disabled={busy}
                  onClick={() => go("code")}
                >
                  Forgot password?
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => go("register")}
                >
                  Create account
                </button>
              </>
            ) : (
              <>
                {(screen === "code" || screen === "email") && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => go(screen === "code" ? "email" : "code")}
                  >
                    {screen === "code"
                      ? "Use verified email instead"
                      : "Use a recovery code instead"}
                  </button>
                )}
                <button
                  className="plain"
                  disabled={busy}
                  type="button"
                  onClick={() => go("login")}
                >
                  Back to login
                </button>
              </>
            )}
          </form>
        )}
        {!backup && (screen === "login" || screen === "register") && (
          <footer className="public-info">
            <p>
              Optional Google Sheets sync creates an editable workbook in your
              Google Drive with a tab for each movie. Review changes here before
              saving.
            </p>
            <a href="/privacy">Privacy Policy</a> ·{" "}
            <a href="/terms">Terms of Service</a>
          </footer>
        )}
      </section>
    </main>
  );
}
