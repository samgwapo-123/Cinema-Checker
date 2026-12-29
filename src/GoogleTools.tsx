import { useEffect, useState, useRef } from "react";
import { db, message } from "./data";
import {
  linkTab,
  tabUrl,
  sheetsApi,
  readDay,
  type Links,
} from "./googleSheets";
import type { Snapshot } from "./offline";
import type { Movie, Report } from "./domain";
import type { Draft } from "./Entry";
import type { ImportDay } from "./excel";
import { makeWeek } from "./workbook";

type Token = { access_token: string; expires_in: number };
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (options: {
            client_id: string;
            scope: string;
            callback: (result: Token) => void;
            error_callback: () => void;
          }) => { requestAccessToken: () => void };
        };
      };
    };
  }
}
export function useSheets(uid: string, online: boolean, ledger?: Snapshot) {
  const [links, setLinks] = useState<Links | null>(null);
  // A saved link predates the weekly layout. Only a successful Sheets sync
  // confirms that this device can open the managed tab directly.
  const formatKey = "top-gross-v3:" + uid;
  const [confirmed, setConfirmed] = useState(() =>
    localStorage.getItem(formatKey),
  );
  function signature(book: Links) {
    return JSON.stringify([book.book, Object.entries(book.tabs).sort()]);
  }
  const needsSync = !!links?.managed && confirmed !== signature(links);
  const [client, setClient] = useState("");
  const [ready, loaded] = useState(false);
  const [error, fail] = useState("");
  const [working, busy] = useState(false);
  const [token, connect] = useState("");
  const [sdk, available] = useState(false);
  const last = useRef<Snapshot | undefined>(undefined);
  const current = useRef(true);
  useEffect(() => {
    current.current = true;
    return () => {
      current.current = false;
    };
  }, []);
  useEffect(() => {
    if (!online) return;
    let active = true;
    loaded(false);
    Promise.all([
      db
        .from("sheet_links")
        .select("book,tabs,managed,version")
        .eq("owner", uid),
      db.from("sheet_config").select("client_id"),
    ]).then(([result, config]) => {
      if (!active) return;
      if (result.error || config.error) {
        fail("Unable to load Google Sheets links. Refresh to retry.");
        return;
      }
      setLinks(result.data[0] ?? null);
      setClient(
        config.data[0]?.client_id ??
          import.meta.env.VITE_GOOGLE_CLIENT_ID ??
          "",
      );
      fail("");
      loaded(true);
    });
    return () => {
      active = false;
    };
  }, [uid, online]);
  useEffect(() => {
    if (!client || !online) return;
    if (window.google?.accounts) {
      available(true);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.onload = () => available(true);
    script.onerror = () =>
      fail("Google sign-in could not load. Refresh to retry.");
    document.head.append(script);
    return () => script.remove();
  }, [client, online]);
  const timer = useRef<number>(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  function authorize() {
    if (!window.google || !client) return;
    fail("");
    busy(true);
    const cancel = () => {
      busy(false);
      fail("Google connection cancelled. Allow pop-ups and try again.");
    };
    try {
      window.google.accounts.oauth2
        .initTokenClient({
          client_id: client,
          scope: "https://www.googleapis.com/auth/drive.file",
          error_callback: cancel,
          callback: (result) => {
            if (!current.current) return;
            if (!result.access_token) return cancel();
            clearTimeout(timer.current);
            timer.current = window.setTimeout(
              () => connect(""),
              Math.max(0, result.expires_in - 60) * 1000,
            );
            last.current = undefined;
            connect(result.access_token);
            busy(false);
          },
        })
        .requestAccessToken();
    } catch {
      cancel();
    }
  }
  async function persist(next: Links | null) {
    const table = db.from("sheet_links");
    const query = links
      ? (next ? table.update(next) : table.delete())
          .eq("owner", uid)
          .eq("version", links.version)
      : table.insert({ ...next, owner: uid });
    const result = await query.select("owner");
    if (result.error || !result.data.length)
      throw Error("Could not save workbook link. Refresh before retrying.");
    setLinks(next);
    if (!next) connect("");
  }
  async function run(action: () => Promise<void>) {
    if (working) return;
    fail("");
    busy(true);
    try {
      await action();
    } catch (e) {
      if (message(e).includes("Reconnect Google")) connect("");
      fail(message(e));
    } finally {
      busy(false);
    }
  }
  function sync() {
    if (
      !ledger ||
      ledger.local ||
      !ledger.movies.length ||
      !token ||
      !ready ||
      !online ||
      working
    )
      return;
    last.current = ledger;
    void run(async () => {
      const next = await sheetsApi(token).sync(
        links,
        ledger.movies,
        ledger.rows,
      );
      if (current.current && next !== links) await persist(next);
      if (
        current.current &&
        ledger.movies.every((m) => next.tabs[m.id] != null)
      ) {
        const stamp = signature(next);
        setConfirmed(stamp);
        localStorage.setItem(formatKey, stamp);
      }
    });
  }
  useEffect(() => {
    if (ledger !== last.current) sync();
  }, [ledger, token, online, ready, working]);
  function url(id: string) {
    return ready && !needsSync && links && links.tabs[id] != null
      ? tabUrl(links.book, links.tabs[id])
      : "";
  }
  return {
    url,
    needsSync,
    error,
    working,
    ready,
    links,
    client,
    sdk,
    authorize,
    sync,
    token,
    run,
    persist,
  };
}

export function GoogleTools({
  s,
  movie,
  rows,
  review,
  local,
}: {
  s: ReturnType<typeof useSheets>;
  movie: Movie;
  rows: Report[];
  review: (d: Draft) => void;
  local: boolean;
}) {
  const [date, choose] = useState(
    rows.filter((r) => !r.voided).at(-1)?.date ?? movie.start_date,
  );
  const [input, change] = useState("");
  const [days, options] = useState<ImportDay[]>([]);
  const { links, token } = s;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const disabled = local || s.working || !s.ready;
  const url = s.url(movie.id);
  return (
    <article>
      <h3>Google Sheets</h3>
      {s.error && <p role="alert">{s.error}</p>}
      {s.working && <p>Connecting to Google Sheets…</p>}
      {local && <p>Reconnect and sync your records to use Google Sheets.</p>}
      {s.needsSync && !local && !s.working && (
        <p>
          {s.client
            ? token
              ? "Sync Google Sheets to prepare the weekly TOP GROSS view."
              : "Reconnect Google to prepare the weekly TOP GROSS view. Then tap Open Excel."
            : "Google access is unavailable. Refresh to check the workbook connection."}{" "}
          Your original rows stay in the tab, hidden below the weekly reports.
        </p>
      )}
      {!links && s.client && (
        <p>
          Google access is optional. Cinema Checker creates and updates a
          workbook in your Drive, reads movie tabs for sync and review, and
          stores their links with your account. Printout photos stay out of
          Sheets.{" "}
          <a href="/privacy" target="_blank" rel="noreferrer">
            Privacy Policy
          </a>
        </p>
      )}
      {s.client && (!links || links.managed) && (
        <button
          disabled={disabled || !s.sdk}
          onClick={token ? s.sync : s.authorize}
        >
          {token
            ? "Sync Google Sheets"
            : links
              ? "Reconnect Google"
              : "Connect Google & create workbook"}
        </button>
      )}
      {links?.managed && (
        <p>
          Enter ticket counts in column C and extra ticket names in B. Set
          screens and special prices during review. Sync Google Sheets to
          refresh the weekly format.
        </p>
      )}
      {!links?.managed && (
        <details open={!url && !s.client}>
          <summary>
            {url ? "Change tab link" : "Link an existing Google Sheets tab"}
          </summary>
          <p>
            Use a separate tab for each movie in the same spreadsheet. Manual
            links only open the tab.
          </p>
          <a
            href={
              links
                ? "https://docs.google.com/spreadsheets/d/" +
                  links.book +
                  "/edit"
                : "https://sheets.new"
            }
            target="_blank"
            rel="noreferrer"
          >
            {links
              ? "Open workbook to add a tab"
              : "Create a blank spreadsheet"}
          </a>
          <label>
            Google Sheets tab URL
            <input
              type="url"
              value={input}
              placeholder="https://docs.google.com/spreadsheets/…/edit#gid=0"
              onChange={(e) => change(e.target.value)}
            />
          </label>
          <button
            disabled={disabled || !input}
            onClick={() =>
              s.run(async () => {
                await s.persist(linkTab(links, movie.id, input));
                change("");
              })
            }
          >
            Save tab link
          </button>
        </details>
      )}
      <label>
        Reporting date
        <input
          type="date"
          value={date}
          onChange={(e) => choose(e.target.value)}
        />
      </label>
      {links?.managed && url && (
        <button
          disabled={disabled || !token || movie.archived}
          onClick={() =>
            s.run(async () => {
              const id = links.tabs[movie.id];
              const values = await sheetsApi(token).read(links.book, [id]);
              if (mounted.current) review(readDay(values.get(id)!, date, rows));
            })
          }
        >
          Review day from Sheets
        </button>
      )}
      <details>
        <summary>Excel files</summary>
        <button
          disabled={!date}
          onClick={() =>
            s.run(async () => {
              const { exportWeek } = await import("./excel");
              const { cells, dates } = makeWeek(
                movie,
                rows,
                date,
                undefined,
                movie.start_date,
              );
              const a = document.createElement("a");
              a.href = URL.createObjectURL(
                new Blob([new Uint8Array(exportWeek(cells))]),
              );
              a.download = movie.title + " " + dates[0] + ".xlsx";
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 30000);
            })
          }
        >
          Export week
        </button>
        <label>
          Import Excel
          <input
            type="file"
            accept=".xlsx"
            disabled={movie.archived}
            onChange={(e) => {
              const file = e.target.files?.[0];
              options([]);
              if (file)
                void s.run(async () => {
                  if (file.size > 5000000)
                    throw Error("Choose an .xlsx file up to 5 MB.");
                  const { importDays } = await import("./excel");
                  options(importDays(new Uint8Array(await file.arrayBuffer())));
                });
            }}
          />
        </label>
        {days.map((d, i) => (
          <button
            key={i}
            disabled={!date || movie.archived}
            onClick={() => {
              const target = d.date ?? date;
              const existing = rows.find((r) => r.date === target);
              if (existing?.voided) return alert("Restore this record first.");
              if (
                confirm(
                  "Review " +
                    d.label +
                    " for " +
                    target +
                    " using the record's pricing?",
                )
              )
                review({
                  ...existing,
                  date: target,
                  ...d.quantities,
                  specials: d.specials ?? existing?.specials ?? [],
                });
            }}
          >
            Review {d.label}
          </button>
        ))}
      </details>
      {links && (
        <button
          disabled={disabled}
          onClick={() => {
            if (
              confirm(
                "Disconnect all movie tabs? The spreadsheet stays in Google Drive.",
              )
            )
              void s.run(() => s.persist(null));
          }}
        >
          Disconnect workbook
        </button>
      )}
    </article>
  );
}
