import {
  layout,
  templateWeek,
  weeklyDay,
  isWeek,
  widths,
  writeLayout,
} from "./sheetLayout.ts";
import type { Movie, Report } from "./domain.ts";
import { readCounts, readSpecials } from "./workbook.ts";

export interface Links {
  book: string;
  tabs: Record<string, number>;
  managed: boolean;
  layout_version?: number;
  version: number;
}
export function tabUrl(book: string, gid: number) {
  if (!/^[\w-]{10,200}$/.test(book) || !Number.isSafeInteger(gid) || gid < 0)
    throw Error("Invalid Google Sheets tab.");
  return "https://docs.google.com/spreadsheets/d/" + book + "/edit#gid=" + gid;
}
export function linkTab(
  previous: Links | null,
  id: string,
  input: string,
): Links {
  const url = new URL(input.trim());
  const book = url.pathname.match(
    /^\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]+)(?:\/edit)?\/?$/,
  )?.[1];
  const gid =
    new URLSearchParams(url.hash.slice(1)).get("gid") ??
    url.searchParams.get("gid");
  if (
    url.origin !== "https://docs.google.com" ||
    !book ||
    !gid ||
    !/^\d+$/.test(gid)
  )
    throw Error(
      "Copy the address of the selected Google Sheets tab, including gid.",
    );
  tabUrl(book, Number(gid));
  if (previous && (previous.managed || previous.book !== book))
    throw Error("Choose a tab in your linked workbook.");
  if (
    Object.entries(previous?.tabs ?? {}).some(
      ([k, v]) => k !== id && v === Number(gid),
    )
  )
    throw Error("That tab already belongs to another movie.");
  return {
    book,
    tabs: { ...previous?.tabs, [id]: Number(gid) },
    managed: false,
    version: (previous?.version ?? 0) + 1,
  };
}
type Value = string | number;
const heading = [
  "Date (YYYY-MM-DD)",
  "Regular",
  "Senior",
  "PWD",
  "Screens",
  "Saved TA",
  "Saved gross",
  "Saved tax",
  "Saved net",
  "Status",
  "Report ID",
  "Version",
];
export function readDay(lines: Value[][], date: string, rows: Report[]) {
  if (!date) throw Error("Choose the report date.");
  if (isWeek(lines, 0)) return weeklyDay(lines, date, rows);
  const existing = rows.find((r) => r.date === date);
  if (existing?.voided)
    throw Error("Restore the voided record in Records first.");
  const candidates = lines
    .slice(1)
    .filter(
      (r) =>
        (r[0] === date || r[0] === Date.parse(date) / 86400000 + 25569) &&
        (existing
          ? r[10] === existing.id && r[11] === existing.version
          : !r[10] && !r[11]),
    );
  if (candidates.length !== 1)
    throw Error(
      "Expected one row for this date and current version. Sync first and check the date and version in Sheets.",
    );
  const line = candidates[0];
  if (
    typeof line[4] !== "number" ||
    !Number.isSafeInteger(line[4]) ||
    line[4] < 1
  )
    throw Error("Enter a positive whole number of screens.");
  const extras = [];
  for (let i = 12; i < line.length; i += 4) extras.push(line.slice(i, i + 4));
  return {
    ...existing,
    date,
    ...readCounts(line.slice(1, 4)),
    screens: line[4],
    specials: readSpecials(extras),
  };
}
export function newTabs(
  movies: Movie[],
  rows: Report[],
  used: Set<string>,
  tabs: Record<string, number>,
) {
  return movies.map((m) => {
    let sheetId;
    do {
      sheetId = crypto.getRandomValues(new Uint32Array(1))[0] >>> 1;
    } while (Object.values(tabs).includes(sheetId));
    tabs[m.id] = sheetId;
    const base =
      m.title
        .replace(/[\\/?*\[\]:]/g, " ")
        .trim()
        .slice(0, 88) || "Movie";
    let title = base;
    for (let i = 2; used.has(title.toLowerCase()); i++)
      title = base + " (" + i + ")";
    used.add(title.toLowerCase());
    const reports = rows.filter((r) => r.assignment_id === m.id);
    const { rowData, heights } = layout(m, reports);
    return {
      properties: {
        sheetId,
        title,
        tabColorStyle: { rgbColor: { blue: 1 } },
        gridProperties: {
          columnCount: 26,
          rowCount: Math.max(1000, rowData.length + 100),
        },
      },
      data: [
        {
          rowData,
          rowMetadata: heights.map((pixelSize) => ({ pixelSize })),
          columnMetadata: widths.map((pixelSize, i) => ({
            pixelSize,
            hiddenByUser: i >= 22,
          })),
        },
      ],
    };
  });
}
function dimensions(sheetId: number) {
  return widths.map((pixelSize, i) => ({
    updateDimensionProperties: {
      range: { sheetId, dimension: "COLUMNS", startIndex: i, endIndex: i + 1 },
      properties: { pixelSize, hiddenByUser: i >= 22 },
      fields: "pixelSize,hiddenByUser",
    },
  }));
}
export function sheetsApi(token: string) {
  async function call(path: string, body?: unknown) {
    const res = await fetch(
      "https://sheets.googleapis.com/v4/spreadsheets" + path,
      {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
      },
    );
    if (!res.ok) {
      const failure = await res.json().catch(() => null);
      const reason = failure?.error?.details?.find(
        (item: { reason?: string }) => item.reason,
      )?.reason;
      if (reason === "SERVICE_DISABLED")
        throw Error(
          "Enable Google Sheets API for the OAuth project, then sync again.",
        );
      if (res.status === 429 || res.status >= 500)
        throw Error(
          "Google Sheets request failed (" +
            res.status +
            "). Retrying automatically.",
        );
      throw Error(
        res.status === 401
          ? "Reconnect Google to sync."
          : res.status === 403 || res.status === 404
            ? "Reconnect Google with the account that created this workbook. Sharing the link alone does not give the app access (" +
              res.status +
              ")."
            : "Google Sheets request failed (" +
              res.status +
              "). Try syncing again.",
      );
    }
    return res.json();
  }
  async function read(book: string, ids: number[]) {
    const result = await call("/" + book + "/values:batchGetByDataFilter", {
      dataFilters: ids.map((sheetId) => ({ gridRange: { sheetId } })),
      valueRenderOption: "FORMULA",
    });
    const values = new Map<number, Value[][]>();
    for (const item of result.valueRanges)
      for (const filter of item.dataFilters)
        values.set(filter.gridRange.sheetId ?? 0, item.valueRange.values ?? []);
    for (const id of ids)
      if (
        !isWeek(values.get(id) ?? [], 0) &&
        !heading.every((h, i) => values.get(id)?.[0]?.[i] === h)
      )
        throw Error(
          "Restore the original Google Sheets header before syncing.",
        );
    return values;
  }
  return {
    read,
    async sync(previous: Links | null, movies: Movie[], rows: Report[]) {
      if (previous) tabUrl(previous.book, 0);
      if (previous && !previous.managed)
        throw Error("Manual links do not grant write access.");
      const tabs = { ...previous?.tabs };
      const missing = movies.filter((m) => tabs[m.id] == null);
      if (!previous) {
        const sheets = newTabs(missing, rows, new Set(), tabs);
        const created = await call("", {
          properties: { title: "Cinema Checker" },
          sheets,
        });
        tabUrl(created.spreadsheetId, tabs[movies[0].id]);
        return {
          book: created.spreadsheetId as string,
          tabs,
          version: 1,
          managed: true,
          layout_version: 3,
        };
      }
      const { book } = previous;
      // Only the version-checked deletion RPC queues a tab. Missing movies
      // alone are never evidence of deletion.
      const pending = Object.keys(tabs).filter((k) => k.startsWith("delete:"));
      const removals: unknown[] = [];
      if (pending.length) {
        const info = await call(
          "/" + book + "?fields=sheets(properties(sheetId,hidden))",
        );
        const visible = new Set<number>();
        const present = new Set<number>();
        for (const { properties: p } of info.sheets) {
          present.add(p.sheetId ?? 0);
          if (!p.hidden) visible.add(p.sheetId ?? 0);
        }
        const targets = new Set<number>();
        for (const key of pending) {
          const id = tabs[key];
          tabUrl(book, id);
          if (
            movies.some((m) => m.id === key.slice(7)) ||
            Object.entries(tabs).some(
              ([k, v]) => !k.startsWith("delete:") && v === id,
            )
          )
            throw Error("Refresh records before removing a linked tab.");
          if (present.has(id)) targets.add(id);
          delete tabs[key];
        }
        if (targets.size) {
          // Verify the original managed template before deleting by ID.
          await read(book, [...targets]);
          if (!missing.length && ![...visible].some((id) => !targets.has(id)))
            removals.push({ addSheet: { properties: {} } });
          for (const sheetId of targets)
            removals.push({ deleteSheet: { sheetId } });
        }
      }
      const ids = movies.map((m) => tabs[m.id]).filter((id) => id != null);
      const data = ids.length
        ? await read(book, ids)
        : new Map<number, Value[][]>();
      const requests: unknown[] = [];
      for (const sheetId of ids) {
        const lines = data.get(sheetId)!;
        const movie = movies.find((m) => tabs[m.id] === sheetId)!;
        const block = layout(
          movie,
          rows.filter((r) => r.assignment_id === movie.id),
          lines,
        );
        if (!templateWeek(lines, 0)) {
          requests.push(
            {
              updateSheetProperties: {
                properties: {
                  sheetId,
                  tabColorStyle: { rgbColor: { blue: 1 } },
                  gridProperties: { frozenRowCount: 0, frozenColumnCount: 0 },
                },
                fields:
                  "tabColorStyle,gridProperties.frozenRowCount,gridProperties.frozenColumnCount",
              },
            },
            ...dimensions(sheetId),
          );
        }
        if (block.upgrades.length)
          requests.push(...dimensions(sheetId).slice(0, 13));
        requests.push(...writeLayout(sheetId, block, true));
      }
      if (missing.length) {
        const info = await call("/" + book + "?fields=sheets.properties.title");
        const used = new Set<string>(
          info.sheets.map((s: { properties: { title: string } }) =>
            s.properties.title.toLowerCase(),
          ),
        );
        for (const sheet of newTabs(missing, rows, used, tabs)) {
          requests.push(
            { addSheet: { properties: sheet.properties } },
            ...writeLayout(
              sheet.properties.sheetId,
              {
                rowData: sheet.data[0].rowData,
                carry: [],
                archive: [],
                edits: [],
                upgrades: [],
                heights: sheet.data[0].rowMetadata.map((r) => r.pixelSize),
              },
              false,
            ),
            ...dimensions(sheet.properties.sheetId),
          );
        }
      }
      requests.push(...removals);
      if (requests.length)
        await call("/" + book + ":batchUpdate", { requests });
      return pending.length || missing.length || previous.layout_version !== 3
        ? {
            ...previous,
            tabs,
            layout_version: 3,
            version: previous.version + 1,
          }
        : previous;
    },
  };
}
