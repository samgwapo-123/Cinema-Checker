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
type ServerResult = {
  configured?: boolean;
  connected?: boolean;
  links?: Links;
  values?: (string | number)[][];
};
async function server(
  action: string,
  fields: Record<string, string> = {},
): Promise<ServerResult> {
  const { data, error } = await db.functions.invoke("sheet-sync", {
    body: { action, ...fields },
  });
  if (error) {
    const info = await error.context?.json?.().catch(() => null);
    throw Error(
      info?.error ?? "Google sync service unavailable. Retrying automatically.",
    );
  }
  return data;
}
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initCodeClient: (options: {
            client_id: string;
            scope: string;
            select_account: boolean;
            callback: (r: { code?: string }) => void;
            error_callback: () => void;
          }) => { requestCode: () => void };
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
  const needsSync = !!links?.managed && links.layout_version !== 3;
  const [client, setClient] = useState("");
  const [ready, loaded] = useState(false);
  const [error, fail] = useState("");
  const [working, busy] = useState(false);
  const [token, connect] = useState("");
  const [configured, configure] = useState(false);
  const [automatic, enable] = useState(false);
  const [synced, markSynced] = useState<Snapshot>();
  const connected = automatic || !!token;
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
        .select("book,tabs,managed,version,layout_version")
        .eq("owner", uid),
      db.from("sheet_config").select("client_id"),
    ]).then(async ([result, config]) => {
      if (!active) return;
      if (result.error || config.error) {
        fail("Unable to load Google Sheets links. Refresh to retry.");
        return;
      }
      const saved = result.data[0] ?? null;
      setLinks(saved);
      const status =
        (saved && !saved.managed) || !config.data[0]?.client_id
          ? ({} as ServerResult)
          : await server("status").catch(() => null);
      if (!active) return;
      configure(!!status?.configured);
      enable(!!status?.connected);
      last.current = undefined;
      setClient(
        config.data[0]?.client_id ??
          import.meta.env.VITE_GOOGLE_CLIENT_ID ??
          "",
      );
      fail(
        status === null
          ? "Could not check automatic sync. Refresh to retry."
          : "",
      );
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
      if (configured) {
        window.google.accounts.oauth2
          .initCodeClient({
            client_id: client,
            scope: "https://www.googleapis.com/auth/drive.file",
            select_account: true,
            error_callback: cancel,
            callback: async ({ code }) => {
              if (!current.current) return;
              if (!code) return cancel();
              try {
                const result = await server("connect", { code });
                if (!current.current) return;
                if (!result.links)
                  throw Error("Reconnect Google to enable automatic sync.");
                setLinks(result.links);
                last.current = ledger;
                markSynced(ledger);
                enable(true);
              } catch (e) {
                fail(message(e));
              } finally {
                busy(false);
              }
            },
          })
          .requestCode();
        return;
      }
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
    if (!next) {
      connect("");
      enable(false);
      markSynced(undefined);
    }
  }
  async function run(action: () => Promise<void>) {
    if (working) return;
    fail("");
    busy(true);
    try {
      await action();
    } catch (e) {
      if (message(e).includes("Reconnect Google")) {
        connect("");
        enable(false);
      }
      fail(message(e));
    } finally {
      busy(false);
    }
  }
  function sync() {
    if (
      !ledger ||
      ledger.local ||
      (!ledger.movies.length && !(automatic && links?.managed)) ||
      !connected ||
      !ready ||
      !online ||
      working
    )
      return;
    last.current = ledger;
    void run(async () => {
      if (automatic) {
        const result = await server("sync");
        if (!result.links)
          throw Error("Reconnect Google to enable automatic sync.");
        if (current.current) {
          setLinks(result.links);
          markSynced(ledger);
        }
        return;
      }
      const next = await sheetsApi(token).sync(
        links,
        ledger.movies,
        ledger.rows,
      );
      if (current.current && next !== links) await persist(next);
      if (current.current) markSynced(ledger);
    });
  }
  useEffect(() => {
    if (ledger !== last.current) sync();
  }, [ledger, token, automatic, online, ready, working]);
  useEffect(() => {
    if (
      !connected ||
      !error.includes("Retrying automatically") ||
      !online ||
      working
    )
      return;
    const retry = window.setTimeout(sync, 30000);
    return () => window.clearTimeout(retry);
  }, [error, online, working, ledger, connected, ready]);
  const status = !links?.managed
    ? ""
    : error
      ? "Google Sheets needs attention in Records."
      : working
        ? "Updating Google Sheets…"
        : !connected
          ? "Reconnect Google in Records for automatic updates."
          : synced === ledger
            ? "Google Sheets synced."
            : "Google Sheets update pending.";
  function url(id: string) {
    return ready && !needsSync && links && links.tabs[id] != null
      ? tabUrl(links.book, links.tabs[id])
      : "";
  }
  return {
    url,
    connected,
    configured,
    automatic,
    status,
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
  const { links, token, connected } = s;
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
            ? connected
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
        <>
          {s.configured && !connected && (
            <p>
              Use the Google account that created the workbook. Connecting
              enables automatic updates across devices and stores an encrypted
              refresh token until you disconnect.
            </p>
          )}
          {!s.configured && (
            <p>Google sync is available for this session only.</p>
          )}
          <button
            disabled={disabled || (!connected && !s.sdk)}
            onClick={connected ? s.sync : s.authorize}
          >
            {connected
              ? "Sync Google Sheets"
              : links
                ? "Reconnect Google"
                : "Connect Google & create workbook"}
          </button>
        </>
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
          disabled={disabled || !connected || movie.archived}
          onClick={() =>
            s.run(async () => {
              const id = links.tabs[movie.id];
              const values = s.automatic
                ? (await server("read", { movie: movie.id })).values
                : (await sheetsApi(token).read(links.book, [id])).get(id);
              if (!values) throw Error("Unable to read this movie tab.");
              if (mounted.current) review(readDay(values, date, rows));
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
