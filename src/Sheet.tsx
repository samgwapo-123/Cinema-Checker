import { useEffect, useRef, useState } from "react";
import {
  createUniver,
  LocaleType,
  type ICellData,
  type IStyleData,
} from "@univerjs/presets";
import { UniverSheetsCorePreset } from "@univerjs/preset-sheets-core";
import en from "@univerjs/preset-sheets-core/locales/en-US";
import "@univerjs/preset-sheets-core/lib/index.css";
import { today as manilaDate, type Movie, type Report } from "./domain.ts";
import type { ImportDay } from "./excel.ts";
import {
  columns,
  makeWeek,
  lastRow,
  readCounts,
  readSpecials,
  type Grid,
  type Inputs,
} from "./workbook.ts";

type Props = {
  movie: Movie;
  reports: Report[];
  onReview: (draft: Partial<Report>) => void;
};
const styles: Record<string, IStyleData> = {
  plain: {},
  heading: { bl: 1 },
  center: { ht: 2 },
  day: { fs: 16, cl: { rgb: "#ff0000" } },
  input: { bg: { rgb: "#d6f8de" }, bl: 1 },
  summary: { bg: { rgb: "#c1e4f5" } },
  total: { bd: { b: { s: 1, cl: { rgb: "#000000" } } } },
};

function toUniver(grid: Grid) {
  const data: Record<number, Record<number, ICellData>> = {};
  for (const [ref, c] of Object.entries(grid)) {
    const row = Number(ref.slice(1)) - 1;
    data[row] ??= {};
    data[row][ref.charCodeAt(0) - 65] = {
      ...(c.formula ? { f: "=" + c.formula } : { v: c.value ?? null }),
      s: {
        ff: "Aptos Narrow",
        fs: 11,
        ...styles[c.style],
        ...(c.money ? { n: { pattern: "#,##0.00" } } : {}),
      },
    };
  }
  return data;
}

function mount(
  container: HTMLDivElement,
  grid: Grid,
  row: number,
  changed: (dirty: boolean) => void,
) {
  const { univer, univerAPI } = createUniver({
    locale: LocaleType.EN_US,
    locales: { [LocaleType.EN_US]: en },
    presets: [
      UniverSheetsCorePreset({
        container,
        header: false,
        footer: false,
        contextMenu: false,
        formulaBar: false,
      }),
    ],
  });
  const book = univerAPI.createWorkbook({
    name: "Cinema Checker",
    sheetOrder: ["week"],
    sheets: {
      week: {
        id: "week",
        name: "Week",
        rowCount: lastRow(grid),
        columnCount: columns.length,
        defaultRowHeight: 28,
        columnData: columns.map((w) => ({ w: Math.round(w * 8) })),
        cellData: toUniver(grid),
      },
    },
  });
  const sheet = book.getActiveSheet();
  const range = sheet.getRange("C" + row + ":C" + (row + 2));
  const extras = sheet.getRange("A" + (row + 3) + ":C" + (row + 5));
  const flags = sheet.getRange("G" + (row + 3) + ":G" + (row + 5));
  const inputs = [range, extras, flags];
  const snapshot = () => inputs.flatMap((r) => r.getValues().flat());
  const hasFormula = () =>
    inputs.some((r) => r.getFormulas().flat().some(Boolean));
  let disposed = false;
  async function protect() {
    const locked = [
      "A1:J" + (row - 1),
      "A" + row + ":B" + (row + 2),
      "D" + row + ":J" + (row + 2),
      "D" + (row + 3) + ":F" + (row + 5),
      "H" + (row + 3) + ":J" + (row + 5),
      "A" + (row + 6) + ":J" + lastRow(grid),
    ];
    const rules = await sheet.getWorksheetPermission().protectRanges(
      locked.map((ref) => ({
        ranges: [sheet.getRange(ref)],
        options: { name: "Read only " + ref },
      })),
    );
    if (disposed) return;
    await Promise.all(
      rules.map((r) =>
        r.setPoint(univerAPI.Enum.RangePermissionPoint.Edit, false),
      ),
    );
    if (disposed) return;
    // Render controllers are registered after workbook creation.
    // Wait until initialization can no longer reset the user's first keystroke.
    const readyStage = univerAPI.Enum.LifecycleStages.Steady;
    if (univerAPI.getCurrentLifecycleStage() < readyStage) {
      await new Promise<void>((resolve) => {
        const sub = univerAPI.addEvent(univerAPI.Event.LifeCycleChanged, () => {
          if (univerAPI.getCurrentLifecycleStage() >= readyStage) {
            sub.dispose();
            resolve();
          }
        });
      });
    }
    if (disposed) return;
    sheet.setActiveRange(sheet.getRange("C" + row));
    sheet.scrollToCell(row - 2, 0);
    const initial = snapshot();
    univerAPI.addEvent(univerAPI.Event.SheetValueChanged, () => {
      changed(snapshot().some((v, i) => v !== initial[i]) || hasFormula());
    });
  }
  return {
    protect,
    dispose() {
      disposed = true;
      // Univer mounts its own React root. Dispose after the parent commit.
      queueMicrotask(() => univer.dispose());
    },
    undo: () => book.undo(),
    redo: () => book.redo(),
    async read() {
      await book.endEditingAsync(true);
      if (hasFormula()) throw Error("Use ticket counts instead of formulas.");
      const paid = flags.getValues();
      return {
        ...readCounts(range.getValues().flat()),
        specials: readSpecials(
          extras.getValues().map((cells, i) => [...cells, paid[i][0]]),
        ),
      };
    },
  };
}

export default function Sheet({ movie, reports, onReview }: Props) {
  const today = manilaDate();
  const [date, setDate] = useState(
    reports.at(-1)?.date ??
      (movie.end_date && movie.end_date < today
        ? movie.end_date
        : movie.start_date > today
          ? movie.start_date
          : today),
  );
  const current = reports.find((r) => r.date === date);
  const [imported, setImported] = useState<Inputs>();
  const [options, setOptions] = useState<ImportDay[]>([]);
  const [index, setIndex] = useState(0);
  const choice = options[index];
  const fileInput = useRef<HTMLInputElement>(null);
  const [dirty, setDirty] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<ReturnType<typeof mount> | null>(null);
  const { cells, row, dates } = makeWeek(movie, reports, date, imported);
  const revision = JSON.stringify([
    movie.id,
    movie.version,
    reports.map((r) => [r.id, r.version]),
  ]);

  useEffect(() => {
    if (!host.current) return;
    let alive = true;
    setReady(false);
    setError("");
    setDirty(Boolean(imported));
    const container = document.createElement("div");
    container.style.height = "100%";
    host.current.replaceChildren(container);
    const grid = mount(container, cells, row, (edited) =>
      setDirty(Boolean(imported) || edited),
    );
    api.current = grid;
    grid
      .protect()
      .then(() => {
        if (alive) setReady(true);
      })
      .catch((e) => {
        console.error(e);
        if (alive)
          setError("Could not protect the formulas. Use Manual Entry.");
      });
    return () => {
      alive = false;
      grid.dispose();
      api.current = null;
    };
  }, [revision, date, imported]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const canReplace = () =>
    !dirty || window.confirm("Discard unsaved ticket counts?");
  async function review() {
    if (!ready || !api.current) return;
    try {
      const values = await api.current.read();
      const overflow = (imported?.specials ?? current?.specials ?? []).slice(3);
      onReview({
        ...current,
        date,
        ...values,
        specials: [...values.specials, ...overflow],
      });
    } catch (e) {
      setError(String(e));
    }
  }
  async function download() {
    try {
      const { exportWeek } = await import("./excel.ts");
      const blob = new Blob([new Uint8Array(exportWeek(cells))], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = movie.title + " " + dates[0] + ".xlsx";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch (e) {
      setError(String(e));
    }
  }
  async function load(file: File) {
    setOptions([]);
    setError("");
    try {
      if (file.size > 5000000) throw Error("Choose an .xlsx file up to 5 MB.");
      const { importDays } = await import("./excel.ts");
      setOptions(importDays(new Uint8Array(await file.arrayBuffer())));
      setIndex(0);
    } catch (e) {
      setError(String(e));
    }
  }
  return (
    <section className="sheet" data-sheet-dirty={dirty}>
      <h2>{movie.title} · Excel</h2>
      <label>
        Reporting date
        <input
          type="date"
          min={movie.start_date}
          max={movie.end_date ?? undefined}
          value={date}
          onChange={(e) => {
            if (e.target.value && e.target.validity.valid && canReplace()) {
              setDate(e.target.value);
              setImported(undefined);
            }
          }}
        />
      </label>
      <p>
        {dates[0]} – {dates[6]} ·{" "}
        {dirty ? "Unsaved changes" : current ? "Saved record" : "New record"}
      </p>
      <p>
        Select the date to edit. Enter counts in green. Below PWD, enter unit
        price, ticket name and quantity. Blank price means free. Use Yes in
        column G only if the sale is already counted.
      </p>
      <div
        style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBlock: 10 }}
      >
        <button disabled={!ready} onClick={() => api.current?.undo()}>
          Undo
        </button>
        <button disabled={!ready} onClick={() => api.current?.redo()}>
          Redo
        </button>
        <button disabled={!ready} onClick={review}>
          Review day
        </button>
        <button onClick={() => fileInput.current?.click()}>Import Excel</button>
        <input
          type="file"
          hidden
          style={{ display: "none" }}
          ref={fileInput}
          accept=".xlsx"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void load(file);
            e.target.value = "";
          }}
        />
        <button
          onClick={download}
          disabled={dirty}
          title="Review and save your changes before exporting"
        >
          Export week
        </button>
      </div>
      {choice && (
        <div>
          <label>
            Source day
            <select
              value={index}
              onChange={(e) => setIndex(Number(e.target.value))}
            >
              {options.map((opt, i) => (
                <option key={i} value={i}>
                  {opt.label} {opt.date}
                </option>
              ))}
            </select>
          </label>
          <p>
            Load counts for {date}.{" "}
            {choice.specials
              ? "Extra tickets will transfer too."
              : "Review legacy pass lines separately."}
          </p>
          {choice.price !== (current ?? movie).price && (
            <p role="alert">
              The workbook price differs from the selected record.
            </p>
          )}
          {choice.date && choice.date !== date ? (
            <p role="alert">
              Select reporting date {choice.date} above to match this day.
            </p>
          ) : (
            <button
              onClick={() => {
                if (canReplace()) {
                  setImported({
                    ...choice.quantities,
                    specials: choice.specials,
                  });
                  setOptions([]);
                }
              }}
            >
              Load counts for review
            </button>
          )}
          <button onClick={() => setOptions([])}>Cancel import</button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <div
        ref={host}
        className="workbook"
        style={{
          height: "max(420px,60vh)",
          position: "relative",
          overflow: "hidden",
          pointerEvents: ready ? "auto" : "none",
        }}
      />
    </section>
  );
}
