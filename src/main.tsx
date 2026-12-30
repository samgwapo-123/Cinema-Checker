import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import {
  Clapperboard,
  Camera,
  House,
  Settings,
  FileSpreadsheet,
  Copy,
  Pencil,
  History,
  RefreshCw,
  ArrowLeft,
  CalendarDays,
} from "lucide-react";
import Auth from "./Auth";
import AccountProfile from "./Profile";
import Entry, { Preview, Photo, type Draft } from "./Entry";
import { MovieForm, Movies } from "./Movies";
import { db, message } from "./data";
import {
  syncLedger,
  deleteArchivedMovie,
  clearSynced,
  backup,
  useServer,
  type Snapshot,
} from "./offline";
import {
  closing,
  latestClosing,
  pendingReports,
  cumulative,
  cinemaLabel,
  money,
  shortDate,
  type Movie,
  type Report,
} from "./domain";
import "./style.css";
import { Install, OfflineAssets } from "./Install";

import { useSheets, GoogleTools } from "./GoogleTools";
const Scan = lazy(() => import("./Scan"));
const nav = [
  ["Home", House],
  ["Records", FileSpreadsheet],
  ["Settings", Settings],
] as const;
const shortcuts = [
  ["Scan Printout", "Upload or take a photo", Camera],
  ["Open Excel", "View & edit movie tab", FileSpreadsheet],
  ["Manual Entry", "Enter figures yourself", Pencil],
  ["Closing Report", "Copy a verified report", Copy],
  ["Records", "Review past days", History],
] as const;
function openReminder(dialog: HTMLDialogElement | null) {
  if (!dialog) return;
  dialog.showModal();
  return () => dialog.close();
}

function App({ uid }: { uid: string }) {
  const key = "assignment:" + uid;
  const [ledger, set] = useState<Snapshot>();
  const [online, network] = useState(navigator.onLine);
  const sheets = useSheets(uid, online, ledger);
  const local = !online || ledger?.local;
  const [id, select] = useState(localStorage.getItem(key));
  const [page, setPage] = useState("Home");
  const [busy, lock] = useState(false);
  const [status, tell] = useState("");
  const [editing, edit] = useState<Movie>();
  const [draft, stage] = useState<Draft>({});
  const [selected, pick] = useState("");
  const [revision, bump] = useState(0);
  const [voids, setVoids] = useState(false);
  const [deferred, defer] = useState(false);
  const [requested, requestDate] = useState<string>();
  const movies = ledger?.movies ?? [];
  const movie =
    movies.find((m) => m.id === id) ??
    movies.find((m) => !m.archived) ??
    movies[0];
  const rows = ledger?.rows.filter((r) => r.assignment_id === movie?.id) ?? [];
  const live = rows.filter((r) => !r.voided);
  const current = live.find((r) => r.id === selected) ?? live.at(-1);
  const pending = movie && !deferred ? pendingReports(movie, rows) : null;
  function openSheets() {
    if (!movie) return;
    const url = sheets.url(movie.id);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
    else navigate("Records");
  }
  function choose(m: Movie) {
    defer(false);
    select(m.id);
    localStorage.setItem(key, m.id);
    pick("");
    setVoids(false);
  }
  async function run(action: () => Promise<void>) {
    if (busy) return;
    lock(true);
    tell("");
    try {
      await action();
    } catch (e) {
      tell(message(e));
    } finally {
      lock(false);
    }
  }
  async function sync(change?: Parameters<typeof syncLedger>[1]) {
    const result = await syncLedger(uid, change);
    set(result);
    return result;
  }
  useEffect(() => {
    void run(async () => {
      await sync();
    });
  }, []);
  useEffect(() => {
    function connection() {
      network(navigator.onLine);
      if (!navigator.onLine)
        set(
          (current) => current && { ...current, local: true, issue: undefined },
        );
    }
    window.addEventListener("online", connection);
    window.addEventListener("offline", connection);
    return () => {
      window.removeEventListener("online", connection);
      window.removeEventListener("offline", connection);
    };
  }, []);
  // Avoid replacing a draft while it is being edited.
  useEffect(() => {
    if (
      !online ||
      busy ||
      !ledger?.local ||
      !["Home", "Movie", "Settings", "Closing Report", "Records"].includes(page)
    )
      return;
    const retry = () =>
      void run(async () => {
        await sync();
      });
    const timer = setTimeout(retry, ledger.issue ? 60000 : 0);
    return () => clearTimeout(timer);
  }, [online, busy, ledger, page]);
  function canLeave() {
    return (
      !busy &&
      !(page === "Verify Figures" && !confirm("Discard unsaved changes?"))
    );
  }
  // Store only a session marker and position in browser history. Never
  // serialize a draft or photo into a browser history entry.
  const [session] = useState(() => crypto.randomUUID());
  const position = useRef(0);
  const screens = useRef(
    new Map<
      number,
      {
        page: string;
        movie?: string;
        selected: string;
        requested?: string;
        editing?: string;
        voids: boolean;
      }
    >(),
  );
  useLayoutEffect(() => {
    history.replaceState({ session, index: 0 }, "");
  }, [session]);
  useLayoutEffect(() => {
    screens.current.set(position.current, {
      page,
      movie: movie?.id,
      selected,
      requested,
      editing: editing?.id,
      voids,
    });
    function back(event: PopStateEvent) {
      const target = event.state;
      if (target?.session !== session || target.index === position.current)
        return;
      const screen = screens.current.get(target.index);
      if (!screen) return;
      if (!canLeave()) {
        history.go(position.current - target.index);
        return;
      }
      position.current = target.index;
      const assignment = movies.find((m) => m.id === screen.movie);
      if (
        !assignment &&
        screen.movie &&
        !["Home", "Records", "Settings", "Add Movie"].includes(screen.page)
      ) {
        setPage("Home");
        tell("");
        return;
      }
      if (assignment && assignment.id !== movie?.id) choose(assignment);
      pick(screen.selected);
      requestDate(screen.requested);
      edit(movies.find((m) => m.id === screen.editing));
      setVoids(screen.voids);
      tell("");
      // Forward must never reopen a discarded draft.
      setPage(screen.page === "Verify Figures" ? "Movie" : screen.page);
      window.scrollTo(0, 0);
    }
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  });
  function show(next: string, replace = false) {
    if (next === page) return;
    if (!replace && page !== "Verify Figures") {
      const index = ++position.current;
      history.pushState({ session, index }, "");
    }
    setPage(next);
  }
  function navigate(next: string) {
    if (!canLeave()) return;
    requestDate(undefined);
    tell("");
    window.scrollTo(0, 0);
    if (next === "Manual Entry") {
      review({});
      return;
    }
    if (next === "Add Movie") edit(undefined);
    show(next);
  }
  function review(d: Draft) {
    stage(d);
    bump((x) => x + 1);
    tell("");
    show("Verify Figures");
    window.scrollTo(0, 0);
  }
  function removeMovie(m: Movie, reports: Report[]) {
    void run(async () => {
      const result = await deleteArchivedMovie(uid, m, reports);
      set(result.ledger);
      if (movie?.id === m.id) {
        const next =
          result.ledger.movies.find((item) => !item.archived) ??
          result.ledger.movies[0];
        if (next) choose(next);
        else {
          select(null);
          localStorage.removeItem(key);
          pick("");
          setVoids(false);
        }
      }
      tell("Deleted “" + m.title + "”." + result.warning);
    });
  }
  function update(m: Movie) {
    void run(async () => {
      const result = await sync({ movie: m });
      choose(m.archived ? (result.movies.find((x) => !x.archived) ?? m) : m);
      const changedStart =
        editing?.id === m.id && editing.start_date !== m.start_date;
      show(m.archived || (m.version && !changedStart) ? "Home" : "Movie", true);
      window.scrollTo(0, 0);
      tell(result.local ? "Movie saved on this device." : "Assignment saved.");
    });
  }
  async function copy(s: string, saved = false, deviceOnly = false) {
    try {
      await navigator.clipboard.writeText(s);
      tell(
        deviceOnly
          ? "Saved on this device and copied. Totals are provisional."
          : saved
            ? "Saved and copied."
            : "Report copied.",
      );
    } catch {
      tell(
        (saved ? "Saved. " : "") +
          "Clipboard unavailable. Select the report text to copy.",
      );
    }
  }
  function save(
    row: Report,
    file: File | undefined,
    acknowledged: boolean,
    changeStatus = false,
  ) {
    void run(async () => {
      const path = file ? uid + "/" + crypto.randomUUID() : row.path;
      const result = await sync({
        row: { ...row, path },
        file,
        ack: acknowledged,
      });
      const saved = result.rows.find((r) => r.id === row.id);
      const assignment = result.movies.find((m) => m.id === row.assignment_id);
      if (!saved || !assignment || saved.version !== row.version + 1)
        throw Error("Record changed during save. Check Records.");
      window.scrollTo(0, 0);
      if (changeStatus) {
        tell(saved.voided ? "Record voided." : "Record restored.");
        setVoids(false);
        return;
      }
      const latest = latestClosing(assignment, saved, result.rows);
      pick(latest.row.id);
      show("Closing Report");
      await copy(latest.text, true, result.local);
    });
  }
  const home = page === "Home";
  const form = page === "Add Movie" || page === "Edit Movie";
  const wide = page === "Verify Figures";
  const prompt = pending && !busy && (
    <dialog
      ref={openReminder}
      className="report-reminder"
      aria-labelledby="reminder-title"
      aria-describedby="reminder-details"
      onCancel={() => defer(true)}
    >
      <div className="reminder-count">
        <CalendarDays aria-hidden="true" />
        {pending.remaining} {pending.remaining === 1 ? "day" : "days"} left to
        enter
      </div>
      <h2 id="reminder-title">
        Add the report for <span>{displayDate(pending.date)}</span>
      </h2>
      <p id="reminder-details">
        Scan that day’s printout or enter the ticket counts by hand.
      </p>
      <div className="reminder-actions">
        <button
          className="primary"
          disabled={busy}
          onClick={() => {
            navigate("Scan Printout");
            requestDate(pending.date);
          }}
        >
          <Camera /> Scan Printout
        </button>
        <button disabled={busy} onClick={() => review({ date: pending.date })}>
          <Pencil /> Manual Entry
        </button>
      </div>
      <button className="reminder-later" onClick={() => defer(true)}>
        Do this later
      </button>
    </dialog>
  );
  return (
    <div className={"shell " + (wide ? "wide" : "")}>
      <header>
        {nav.some(([n]) => n === page) ? (
          <Clapperboard />
        ) : (
          <button aria-label="Back" onClick={() => history.back()}>
            <ArrowLeft />
          </button>
        )}
        <h1>
          {home ? "Cinema Checker" : page === "Movie" ? movie?.title : page}
        </h1>
        <button
          aria-label="Account"
          className="avatar"
          onClick={() => navigate("Settings")}
        >
          {(movie?.checker || "C").slice(0, 1).toUpperCase()}
        </button>
      </header>
      <OfflineAssets home={home && !busy && ledger?.pending === 0} />
      {home && <Install />}
      {ledger && (
        <div
          className={local ? "sync-note pending-sync" : "sync-note"}
          aria-live="polite"
        >
          {local ? (
            <>
              <strong>
                {online ? "Waiting to sync" : "Offline"} · {ledger.pending}{" "}
                pending
              </strong>
              <p>Saved on this device. Totals are provisional until synced.</p>
              {online && ledger.issue && <p>{ledger.issue}</p>}
              {online && !busy && !wide && (
                <button
                  onClick={() =>
                    run(async () => {
                      await sync();
                    })
                  }
                >
                  Retry sync
                </button>
              )}
            </>
          ) : busy ? (
            "Saving changes…"
          ) : sheets.status ? (
            "Online · Records saved · " + sheets.status
          ) : (
            "Online · All changes synced"
          )}
        </div>
      )}
      {status && (
        <aside role="status" onClick={() => tell("")}>
          {status}
        </aside>
      )}
      {busy && (
        <small role="status">
          {online ? "Syncing with Supabase…" : "Saving on this device…"}
        </small>
      )}
      {!ledger ? (
        !busy && (
          <button
            onClick={() =>
              run(async () => {
                await sync();
              })
            }
          >
            Retry connection
          </button>
        )
      ) : (
        <>
          {page === "Movie" && movie && (
            <>
              {prompt}
              <article>
                <h2>
                  {movie.mall} · {cinemaLabel(movie.cinema)} {movie.format}
                </h2>
                <p>
                  {movie.checker} · ₱{money(movie.price)} regular
                </p>
                <div className="spread">
                  Cumulative Gross{" "}
                  <strong>
                    ₱{money(cumulative(rows, movie.id, "9999-12-31").gross)}
                  </strong>
                </div>
              </article>
              {movie.archived && (
                <aside>
                  Archived. Restore this movie on Home to enter sales.
                </aside>
              )}
              <div className="shortcuts">
                {shortcuts
                  .filter(
                    ([n]) =>
                      !pending ||
                      (n !== "Scan Printout" && n !== "Manual Entry"),
                  )
                  .map(([n, hint, Icon]) => (
                    <button
                      className={
                        "card " + (n === "Scan Printout" ? "primary" : "")
                      }
                      key={n}
                      disabled={
                        movie.archived &&
                        n !== "Closing Report" &&
                        n !== "Records"
                      }
                      onClick={() =>
                        n === "Open Excel" ? openSheets() : navigate(n)
                      }
                    >
                      <Icon />
                      <span>
                        {n}
                        <small>
                          {n === "Open Excel" && !sheets.url(movie.id)
                            ? sheets.needsSync
                              ? "Set up weekly TOP GROSS"
                              : "Connect a workbook"
                            : hint}
                        </small>
                      </span>
                    </button>
                  ))}
              </div>
            </>
          )}
          {page === "Settings" && (
            <article>
              {online ? (
                <AccountProfile />
              ) : (
                <p>Reconnect to manage your account.</p>
              )}
              <Install settings />
              {Boolean(ledger.pending) && (
                <button
                  onClick={() =>
                    run(async () => {
                      await backup(uid);
                      tell("Private backup downloaded. Keep it safe.");
                    })
                  }
                >
                  Download private backup
                </button>
              )}
              {online && ledger.issue && Boolean(ledger.pending) && (
                <button
                  onClick={() =>
                    run(async () => {
                      const queue = await backup(uid);
                      if (
                        confirm(
                          "Check that your private backup downloaded. Discard ALL pending changes on this device and reload server records? You will need to re-enter any missing figures.",
                        )
                      ) {
                        set(await useServer(uid, queue));
                        tell("Server records loaded.");
                      }
                    })
                  }
                >
                  Resolve conflict using server records
                </button>
              )}
              <p>Reporting time zone · Asia/Manila</p>
              <button
                onClick={() =>
                  run(async () => {
                    const result = await sync();
                    if (!result.local) tell("Records refreshed.");
                  })
                }
              >
                <RefreshCw /> Refresh records
              </button>
              <button
                onClick={() =>
                  run(async () => {
                    await clearSynced(uid);
                    const { error } = await db.auth.signOut({ scope: "local" });
                    if (error) throw error;
                  })
                }
              >
                Sign Out
              </button>
            </article>
          )}
          {home && !movies.length && sheets.links?.managed && online && (
            <article>
              {sheets.error && <p role="alert">{sheets.error}</p>}
              {!sheets.connected ? (
                <button
                  disabled={!sheets.sdk || !sheets.ready || sheets.working}
                  onClick={sheets.authorize}
                >
                  Reconnect Google to finish syncing movie tabs
                </button>
              ) : sheets.error ? (
                <button disabled={sheets.working} onClick={sheets.sync}>
                  Retry Google Sheets sync
                </button>
              ) : (
                <small>Your Google workbook is linked.</small>
              )}
            </article>
          )}
          {home && (
            <Movies
              movies={movies}
              rows={ledger.rows}
              busy={busy}
              save={update}
              remove={removeMovie}
              synced={!local && !ledger.pending}
              choose={(m) => {
                choose(m);
                navigate("Movie");
              }}
              edit={(m) => {
                edit(m);
                navigate(m ? "Edit Movie" : "Add Movie");
              }}
            />
          )}
          {form && (
            <MovieForm
              initial={editing}
              last={movie}
              save={update}
              busy={busy}
              cancel={() => navigate("Home")}
            />
          )}
          {page === "Records" &&
            (!movie ? (
              <button onClick={() => navigate("Add Movie")}>Add Movie</button>
            ) : (
              <>
                <select
                  aria-label="Assignment"
                  value={movie.id}
                  onChange={(e) =>
                    choose(movies.find((m) => m.id === e.target.value)!)
                  }
                >
                  {movies.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title} · {m.mall} {cinemaLabel(m.cinema)} {m.format} ·{" "}
                      {m.start_date}
                      {m.archived ? " (Archived)" : ""}
                    </option>
                  ))}
                </select>
                <div className="pair">
                  <button
                    disabled={!online || !sheets.url(movie.id)}
                    onClick={openSheets}
                  >
                    Open Excel
                  </button>
                  <button onClick={() => setVoids(!voids)}>
                    {voids ? "Show active" : "Show voided"}
                  </button>
                </div>
                <GoogleTools
                  key={movie.id}
                  s={sheets}
                  movie={movie}
                  rows={rows}
                  review={review}
                  local={!!local}
                />
                {!rows.some((r) => r.voided === voids) && (
                  <p>No {voids ? "voided" : "verified"} records.</p>
                )}
                {rows
                  .filter((r) => r.voided === voids)
                  .reverse()
                  .map((r) => (
                    <article key={r.id}>
                      <div className="spread">
                        <strong>{shortDate(r.date)}</strong>
                        <span>
                          ₱{money(r.gross)} gross
                          <br />
                          <small>₱{money(r.net)} net</small>
                        </span>
                      </div>
                      <div className="flex gap-2 flex-wrap">
                        {!voids && (
                          <>
                            <button
                              onClick={() => {
                                pick(r.id);
                                navigate("Closing Report");
                              }}
                            >
                              Report
                            </button>
                            <button
                              disabled={movie.archived}
                              onClick={() => review(r)}
                            >
                              <Pencil /> Edit
                            </button>
                          </>
                        )}
                        <button
                          disabled={busy}
                          onClick={() => {
                            if (
                              confirm(
                                (voids ? "Restore" : "Void") +
                                  " this record and recalculate totals?",
                              )
                            )
                              save(
                                { ...r, voided: !voids },
                                undefined,
                                true,
                                true,
                              );
                          }}
                        >
                          {voids ? "Restore" : "Void"}
                        </button>
                      </div>
                      <Audit id={r.id} />
                    </article>
                  ))}
              </>
            ))}
          {movie &&
            page === "Closing Report" &&
            (current ? (
              <>
                {prompt}
                <select
                  aria-label="Reporting date"
                  value={current.id}
                  onChange={(e) => pick(e.target.value)}
                >
                  {live.map((r) => (
                    <option key={r.id} value={r.id}>
                      {shortDate(r.date)} · {movie.title}
                    </option>
                  ))}
                </select>
                <Preview report={closing(movie, current, rows)} copy={copy} />
                {current.path && (
                  <Photo key={current.path} path={current.path} />
                )}
                <div className="pair">
                  <button
                    disabled={movie.archived}
                    onClick={() => review(current)}
                  >
                    Edit figures
                  </button>
                  <button
                    onClick={() => {
                      edit(movie);
                      navigate("Edit Movie");
                    }}
                  >
                    Edit assignment
                  </button>
                </div>
              </>
            ) : (
              <article>
                No verified reports yet.
                <button
                  disabled={movie.archived}
                  onClick={() => navigate("Manual Entry")}
                >
                  Manual Entry
                </button>
              </article>
            ))}
          {page === "Verify Figures" && movie && (
            <Entry
              key={revision}
              movie={movie}
              draft={draft}
              rows={rows}
              save={save}
              copy={copy}
              review={review}
              busy={busy}
            />
          )}
          <Suspense fallback={<p>Loading {page}…</p>}>
            {page === "Scan Printout" && movie && (
              <>
                {requested && <h2>Printout for {displayDate(requested)}</h2>}
                <Scan
                  pricing={movie}
                  onResult={(file, turns, reading) => {
                    const mismatch =
                      requested && reading?.date && requested !== reading.date;
                    review({
                      file,
                      turns,
                      reading: mismatch
                        ? {
                            ...reading,
                            warnings: [
                              `You asked for ${shortDate(requested)}, but the scan shows ${shortDate(reading.date)}. Check the report date before saving.`,
                              ...reading.warnings,
                            ],
                          }
                        : reading,
                      ...(requested ? { date: requested } : {}),
                      ...(reading
                        ? {
                            r: reading.r,
                            sr: reading.sr,
                            pwd: reading.pwd,
                            specials: reading.specials,
                            official: reading.official,
                            use_official: reading.official !== null,
                            screens: reading.screens,
                            date: reading.date || requested || "",
                          }
                        : {}),
                    });
                  }}
                />
              </>
            )}
          </Suspense>
        </>
      )}
      <nav>
        {nav.map(([n, Icon]) => (
          <button
            key={n}
            disabled={busy || !ledger}
            aria-current={page === n ? "page" : undefined}
            onClick={() => navigate(n)}
          >
            <Icon />
            {n}
          </button>
        ))}
      </nav>
    </div>
  );
}
function displayDate(date: string) {
  return new Date(date).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}
function Audit({ id }: { id: string }) {
  const [logs, set] = useState<string[]>([]);
  return (
    <details
      onToggle={async (e) => {
        if (!e.currentTarget.open) return;
        const { data, error } = await db
          .from("audit_logs")
          .select("version,created_at,snapshot")
          .eq("report_id", id)
          .order("version", { ascending: false });
        set(
          error
            ? [error.message]
            : data.map(
                (v) =>
                  "v" +
                  v.version +
                  " · " +
                  new Date(v.created_at).toLocaleString("en-PH", {
                    timeZone: "Asia/Manila",
                  }) +
                  " · " +
                  v.snapshot.admissions +
                  " tickets · ₱" +
                  money(v.snapshot.gross) +
                  (v.snapshot.voided ? " · voided" : ""),
              ),
        );
      }}
    >
      <summary>
        <History size={16} /> History
      </summary>
      {logs.map((s) => (
        <p key={s}>{s}</p>
      ))}
    </details>
  );
}
createRoot(document.getElementById("root")!).render(
  <Auth>{(user) => <App key={user.id} uid={user.id} />}</Auth>,
);
