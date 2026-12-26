import { useEffect, useState } from "react";
import { Eye, EyeOff, Printer } from "lucide-react";
import { account, sendLink, type Profile, type Backup } from "./account";
import { message } from "./data";

export function Password({
  label = "Password",
  fresh = false,
}: {
  label?: string;
  fresh?: boolean;
}) {
  const [show, set] = useState(false);
  return (
    <label>
      {label}
      <span className="password">
        <input
          name="password"
          aria-label={label}
          type={show ? "text" : "password"}
          minLength={fresh ? 10 : undefined}
          autoComplete={fresh ? "new-password" : "current-password"}
          required
        />
        <button
          type="button"
          className="reveal"
          aria-label={show ? "Hide password" : "Show password"}
          onClick={() => set(!show)}
        >
          {show ? <EyeOff /> : <Eye />}
        </button>
      </span>
      {fresh && <span className="hint">Use at least 10 characters.</span>}
    </label>
  );
}
export function Codes({
  backup,
  username,
  done,
}: {
  backup: Backup;
  username: string;
  done: () => void;
}) {
  const [copied, set] = useState(false);
  return (
    <article className="backup">
      <h2>Save your recovery codes</h2>
      {backup.warning && <aside role="alert">{backup.warning}</aside>}
      <p>
        Username <strong>{username}</strong>
      </p>
      <p>
        Write these down or print them. Keep them private. If you forget your
        password, use any one code to get back in.
      </p>
      <div className="code-list">
        {backup.codes.map((c) => (
          <code key={c}>{c}</code>
        ))}
      </div>
      <p>
        This is the only time you’ll see these codes. Each reset replaces the
        whole list.
      </p>
      <div className="pair">
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(backup.codes.join("\n"));
              set(true);
            } catch {
              window.alert(
                "Select the codes to copy them, or print this page.",
              );
            }
          }}
        >
          {copied ? "Copied" : "Copy codes"}
        </button>
        <button type="button" onClick={() => window.print()}>
          <Printer /> Print
        </button>
      </div>
      <button className="primary" type="button" onClick={done}>
        I saved my codes
      </button>
    </article>
  );
}
export default function AccountProfile() {
  const [info, set] = useState<Profile>();
  const [task, choose] = useState<"email" | "codes">();
  const [backup, save] = useState<Backup>();
  const [busy, lock] = useState(false);
  const [notice, tell] = useState("");
  const load = () => account<Profile>("profile").then(set);
  useEffect(() => {
    load().catch((e) => tell(message(e)));
  }, []);
  async function run(fn: () => Promise<void>) {
    lock(true);
    tell("");
    try {
      await fn();
    } catch (e) {
      tell(message(e));
    } finally {
      lock(false);
    }
  }
  if (!info)
    return (
      <aside>
        {notice || "Loading profile…"}
        {notice && <button onClick={() => run(load)}>Try again</button>}
      </aside>
    );
  if (backup)
    return (
      <Codes
        username={info.username}
        backup={backup}
        done={() => save(undefined)}
      />
    );
  return (
    <section className="profile stack">
      <h2>My profile</h2>
      <div>
        Username<strong>{info.username}</strong>
      </div>
      <div>
        Recovery email<strong>{info.email}</strong>
      </div>
      <aside>
        {info.verified
          ? "Verified. You can reset your password by email."
          : "Not verified yet. You can still log in and use your recovery codes."}
      </aside>
      {!info.verified && (
        <button
          disabled={busy}
          className="primary"
          onClick={() =>
            run(async () => {
              await sendLink("verify", info.username, info.email);
              tell(
                "Open the link in your email on this device, using this browser. It may take a few minutes.",
              );
            })
          }
        >
          Verify Email
        </button>
      )}
      {task ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const fields = new FormData(e.currentTarget);
            const password = String(fields.get("password"));
            void run(async () => {
              if (task === "email") {
                await account("email", {
                  email: String(fields.get("email")),
                  password,
                });
                await load();
                tell("Address saved. Verify it to use email recovery.");
              } else save(await account<Backup>("codes", { password }));
              choose(undefined);
            });
          }}
        >
          {task === "email" ? (
            <label>
              New recovery email
              <input type="email" name="email" required autoComplete="email" />
            </label>
          ) : (
            <aside>
              All previous codes will stop working. Have a pen ready to save the
              new ones.
            </aside>
          )}
          <Password label="Current password" />
          <div className="pair">
            <button
              type="button"
              disabled={busy}
              onClick={() => choose(undefined)}
            >
              Cancel
            </button>
            <button disabled={busy} className="primary">
              {task === "email" ? "Save email" : "Replace codes"}
            </button>
          </div>
        </form>
      ) : (
        <>
          <button
            disabled={busy}
            onClick={() => {
              choose("email");
              tell("");
            }}
          >
            Change recovery email
          </button>
          <button
            disabled={busy}
            onClick={() => {
              choose("codes");
              tell("");
            }}
          >
            Get new recovery codes
          </button>
        </>
      )}
      <div role="status">{busy ? "Please wait…" : notice}</div>
    </section>
  );
}
