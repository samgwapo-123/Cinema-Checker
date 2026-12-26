import { useEffect, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { Clapperboard, Eye, EyeOff } from "lucide-react";
import { configured, db, message } from "./data";

export default function Auth({
  children,
}: {
  children: (user: User) => ReactNode;
}) {
  const [user, setUser] = useState<User | null>();
  const [signup, setSignup] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!configured) return;
    const { data } = db.auth.onAuthStateChange((_, session) =>
      setUser(session?.user ?? null),
    );
    return () => data.subscription.unsubscribe();
  }, []);
  if (user) return children(user);
  return (
    <main className="login">
      <section>
        <Clapperboard size={52} className="mx-auto" />
        <h1>
          Cinema
          <br />
          Checker
        </h1>
        <p>Movie Sales & Closing Report</p>
        {!configured ? (
          <article>
            Connect Supabase to get started. Set the project URL and publishable
            key in .env.local using .env.example, then restart Vite.
          </article>
        ) : user === undefined ? (
          "Checking session…"
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const values = new FormData(e.currentTarget);
              const credentials = {
                email: String(values.get("email")).trim(),
                password: String(values.get("password")),
              };
              setBusy(true);
              setNotice("");
              try {
                const { error } = await (signup
                  ? db.auth.signUp(credentials)
                  : db.auth.signInWithPassword(credentials));
                if (error) throw error;
                if (signup)
                  setNotice("Check your email for a confirmation link.");
              } catch (e) {
                setNotice(message(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            <input
              aria-label="Email"
              name="email"
              autoComplete="email"
              type="email"
              placeholder="Email"
              required
            />
            <div className="relative">
              <input
                aria-label="Password"
                name="password"
                autoComplete={signup ? "new-password" : "current-password"}
                type={show ? "text" : "password"}
                placeholder="Password"
                required
              />
              <button
                type="button"
                className="reveal"
                aria-label="Toggle password"
                onClick={() => setShow(!show)}
              >
                {show ? <EyeOff /> : <Eye />}
              </button>
            </div>
            <button disabled={busy} className="primary">
              {signup ? "Sign Up" : "Log In"}
            </button>
            <button
              className="plain"
              type="button"
              onClick={() => {
                setSignup(!signup);
                setNotice("");
              }}
            >
              {signup ? "Already registered? Log In" : "New here? Sign Up"}
            </button>
            <div role="status">{notice}</div>
          </form>
        )}
      </section>
    </main>
  );
}
