import { useEffect, useRef, useState } from "react";
import { Maximize2, Minimize2, Pencil } from "lucide-react";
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
  input: { bg: { rgb: "#d6f8de" } },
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
  const inputs = [range, extras];
  const snapshot = () => inputs.flatMap((r) => r.getValues().flat());
  const hasFormula = () =>
    inputs.some((r) => r.getFormulas().flat().some(Boolean));
  let disposed = false;
  async function protect() {
    const locked = [
      "A1:I" + (row - 1),
      "A" + row + ":B" + (row + 2),
      "D" + row + ":I" + (row + 5),
      "A" + (row + 6) + ":I" + lastRow(grid),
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
    async values() {
      await book.endEditingAsync(true);
      if (hasFormula()) throw Error("Use ticket counts instead of formulas.");
      return {
        counts: range.getValues().flat(),
        extras: extras
          .getValues()
          .map((cells, i) => [
            ...cells,
            grid["D" + (row + 3 + i)].formula === "0" ? "Yes" : undefined,
          ]),
      };
    },
  };
}

type DayValues = Awaited<ReturnType<ReturnType<typeof mount>["values"]>>;

function DayEditor({
  values,
  date,
  apply,
  cancel,
}: {
  values: DayValues;
  date: string;
  apply: (inputs: Inputs) => void;
  cancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [length, setLength] = useState(values.extras.length);
  const [error, setError] = useState("");
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="report-reminder day-editor"
      ref={dialog}
      aria-labelledby="editor-title"
      onCancel={cancel}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const number = (key: string) =>
            data.get(key) === "" ? null : Number(data.get(key));
          try {
            const counts = readCounts(["r", "sr", "pwd"].map(number));
            const specials = readSpecials(
              Array.from({ length }, (_, i) => [
                number("price" + i),
                data.get("name" + i),
                number("qty" + i),
                data.has("included" + i) ? "Yes" : "No",
              ]),
            );
            apply({ ...counts, specials });
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          }
        }}
      >
        <h2 id="editor-title">Edit day · {date}</h2>
        <div className="editor-fields">
          {["Regular", "Senior", "PWD"].map((name, i) => (
            <label key={name}>
              {name}
              <input
                name={["r", "sr", "pwd"][i]}
                type="number"
                inputMode="numeric"
                min="0"
                required
                defaultValue={String(values.counts[i] ?? "")}
              />
            </label>
          ))}
        </div>
        <p>
          Enter 0 for no sales. Free tickets stay on the sheet and are excluded
          from TA.
        </p>
        {Array.from({ length }, (_, i) => {
          const [unit, label, qty, covered] = values.extras[i] ?? [];
          return (
            <fieldset key={i}>
              <legend>Special ticket {i + 1}</legend>
              <div className="editor-fields">
                <label>
                  Price (₱)
                  <input
                    name={"price" + i}
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="Free"
                    defaultValue={String(unit ?? "")}
                  />
                </label>
                <label>
                  Category
                  <input name={"name" + i} defaultValue={String(label ?? "")} />
                </label>
                <label>
                  Qty
                  <input
                    name={"qty" + i}
                    type="number"
                    min="1"
                    inputMode="numeric"
                    defaultValue={String(qty ?? "")}
                  />
                </label>
              </div>
              <label>
                <input
                  type="checkbox"
                  name={"included" + i}
                  defaultChecked={covered === "Yes"}
                />{" "}
                Sale already in gross
              </label>
            </fieldset>
          );
        })}
        <button type="button" onClick={() => setLength(length + 1)}>
          Add special ticket
        </button>
        {error && <p role="alert">{error}</p>}
        <div className="pair">
          <button type="button" onClick={cancel}>
            Cancel
          </button>
          <button className="primary">Apply to sheet</button>
        </div>
      </form>
    </dialog>
  );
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
  const [editor, setEditor] = useState<DayValues>();
  const [full, setFull] = useState(false);
  const section = useRef<HTMLElement>(null);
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
    if (!dirty && !editor) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, editor]);
  const canReplace = () =>
    !dirty || window.confirm("Discard unsaved ticket counts?");
  useEffect(() => {
    if (!full) return;
    const changed = () => {
      if (!document.fullscreenElement) setFull(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement && !editor)
        setFull(false);
    };
    document.addEventListener("fullscreenchange", changed);
    window.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("fullscreenchange", changed);
      window.removeEventListener("keydown", escape);
    };
  }, [full, editor]);
  function toggleFull() {
    if (full) {
      if (document.fullscreenElement === section.current)
        void document.exitFullscreen().catch(() => {});
      setFull(false);
    } else {
      setFull(true);
      // Keep the edge-to-edge layout when the platform denies native fullscreen.
      void section.current?.requestFullscreen?.().catch(() => {});
    }
  }
  async function review(edit = false) {
    if (!ready || !api.current) return;
    try {
      const values = await api.current.values();
      const overflow = (imported?.specials ?? current?.specials ?? []).slice(3);
      if (edit) {
        setError("");
        setEditor({
          counts: values.counts,
          extras: [
            ...values.extras,
            ...overflow.map((s) => [
              s.price,
              s.name,
              s.qty,
              s.included ? "Yes" : "No",
            ]),
          ],
        });
        return;
      }
      onReview({
        ...current,
        date,
        ...readCounts(values.counts),
        specials: [...readSpecials(values.extras), ...overflow],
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
    <section
      ref={section}
      className={full ? "sheet sheet-full" : "sheet"}
      data-sheet-dirty={dirty || Boolean(editor)}
    >
      {editor && (
        <DayEditor
          values={editor}
          date={date}
          cancel={() => setEditor(undefined)}
          apply={(values) => {
            setReady(false);
            setDirty(true);
            setImported(values);
            setEditor(undefined);
          }}
        />
      )}
      <h2>{movie.title} · Excel</h2>
      <label>
        Reporting date
        <input
          type="date"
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
        Select a reporting date, then use Edit day or type in the green cells.
        Choose Review day to verify and save. Free tickets do not count toward
        TA.
      </p>
      <div className="sheet-tools">
        <button data-expand-sheet onClick={toggleFull}>
          {full ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
          {full ? "Exit full screen" : "Full screen"}
        </button>
        <button disabled={!ready} onClick={() => review(true)}>
          <Pencil size={16} />
          Edit day
        </button>
        <button
          className="review-day"
          disabled={!ready}
          onClick={() => review()}
        >
          Review day
        </button>
        <button disabled={!ready} onClick={() => api.current?.undo()}>
          Undo
        </button>
        <button disabled={!ready} onClick={() => api.current?.redo()}>
          Redo
        </button>
        {!full && (
          <button onClick={() => fileInput.current?.click()}>
            Import Excel
          </button>
        )}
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
        {!full && (
          <button
            onClick={download}
            disabled={dirty}
            title="Review and save your changes before exporting"
          >
            Export week
          </button>
        )}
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
          height: full ? undefined : "max(420px,60vh)",
          position: "relative",
          overflow: "hidden",
          pointerEvents: ready ? "auto" : "none",
        }}
      />
    </section>
  );
}
