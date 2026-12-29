import type { Movie, Report } from "./domain.ts";
import { readCounts, readSpecials } from "./workbook.ts";

export interface Links {
  book: string;
  tabs: Record<string, number>;
  managed: boolean;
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
export function reportLine(r: Report): Value[] {
  return [
    r.date,
    r.r,
    r.sr,
    r.pwd,
    r.screens,
    r.admissions,
    r.gross,
    r.tax,
    r.net,
    r.voided ? "Void" : "Saved",
    r.id,
    r.version,
    ...r.specials.flatMap((s) => [
      s.price,
      s.name,
      s.qty,
      s.included ? "Yes" : "No",
    ]),
  ];
}
export function readDay(lines: Value[][], date: string, rows: Report[]) {
  if (!date) throw Error("Choose the report date.");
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
function row(line: Value[], header = false) {
  return {
    values: line.map((v) => ({
      userEnteredValue:
        typeof v === "number" ? { numberValue: v } : { stringValue: v },
      ...(header
        ? {
            userEnteredFormat: {
              backgroundColor: { red: 0.07, green: 0.32, blue: 0.23 },
              textFormat: {
                bold: true,
                foregroundColor: { red: 1, green: 1, blue: 1 },
              },
            },
          }
        : {}),
    })),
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
    const groups = reports.reduce((n, r) => Math.max(n, r.specials.length), 3);
    const headers = [
      ...heading,
      ...Array.from({ length: groups }, (_, i) =>
        ["Price", "Ticket", "Qty", "Already paid"].map(
          (h) => h + " " + (i + 1),
        ),
      ).flat(),
    ];
    return {
      properties: {
        sheetId,
        title,
        gridProperties: {
          frozenRowCount: 1,
          frozenColumnCount: 1,
          columnCount: Math.max(52, headers.length),
          rowCount: Math.max(1000, reports.length + 100),
        },
      },
      data: [
        {
          rowData: [
            row(headers, true),
            ...reports.map((r) => row(reportLine(r))),
          ],
          columnMetadata: headers.map((_, i) => ({
            pixelSize: i === 0 ? 170 : 120,
          })),
        },
      ],
    };
  });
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
    if (!res.ok)
      throw Error(
        res.status === 401
          ? "Reconnect Google to sync."
          : res.status === 403 || res.status === 404
            ? "Check the Google account, Sheets API and workbook access."
            : "Google Sheets request failed (" +
              res.status +
              "). Try syncing again.",
      );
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
      if (!heading.every((h, i) => values.get(id)?.[0]?.[i] === h))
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
        };
      }
      const { book } = previous;
      const ids = movies.map((m) => tabs[m.id]).filter((id) => id != null);
      const data = ids.length
        ? await read(book, ids)
        : new Map<number, Value[][]>();
      const requests: unknown[] = [];
      for (const sheetId of ids) {
        const known = new Set(
          data.get(sheetId)!.map((line) => line[10] + ":" + line[11]),
        );
        const additions = rows.filter(
          (r) =>
            tabs[r.assignment_id] === sheetId &&
            !known.has(r.id + ":" + r.version),
        );
        if (additions.length)
          requests.push({
            appendCells: {
              sheetId,
              rows: additions.map((r) => row(reportLine(r))),
              fields: "userEnteredValue",
            },
          });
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
            {
              updateCells: {
                start: { sheetId: sheet.properties.sheetId },
                rows: sheet.data[0].rowData,
                fields: "userEnteredValue,userEnteredFormat",
              },
            },
            {
              updateDimensionProperties: {
                range: {
                  sheetId: sheet.properties.sheetId,
                  dimension: "COLUMNS",
                  startIndex: 0,
                  endIndex: 1,
                },
                properties: { pixelSize: 170 },
                fields: "pixelSize",
              },
            },
          );
        }
      }
      if (requests.length)
        await call("/" + book + ":batchUpdate", { requests });
      return missing.length
        ? { ...previous, tabs, version: previous.version + 1 }
        : previous;
    },
  };
}
