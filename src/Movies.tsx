import { useState } from "react";
import {
  Clapperboard,
  ChevronRight,
  Plus,
  Trash2,
  ArchiveRestore,
  Archive,
  Pencil,
} from "lucide-react";
import {
  today,
  cinemaLabel,
  cumulative,
  money,
  discounted,
  type Movie,
  type Report,
} from "./domain";

export function MovieCard({
  movie: m,
  rows,
  open,
}: {
  movie: Movie;
  rows: Report[];
  open: () => void;
}) {
  const sum = cumulative(rows, m.id, "9999-12-31");
  return (
    <button className="card movie" onClick={open}>
      <span className="poster">
        <Clapperboard size={32} />
        {m.format}
      </span>
      <span className="flex-1 min-w-0">
        <strong>{m.title}</strong>
        <small>
          {m.mall} · {cinemaLabel(m.cinema)} {m.format}
        </small>
        <small className="mt-3">Cumulative Gross</small>
        <b>₱{money(sum.gross)}</b>
      </span>
      <ChevronRight />
    </button>
  );
}

export function Movies({
  movies,
  rows,
  choose,
  edit,
  remove,
  synced,
  save,
  busy,
}: {
  movies: Movie[];
  rows: Report[];
  choose: (m: Movie) => void;
  edit: (m?: Movie) => void;
  remove: (m: Movie, reports: Report[]) => void;
  synced: boolean;
  save: (m: Movie) => void;
  busy: boolean;
}) {
  const [arch, set] = useState(false);
  const list = movies.filter((m) => m.archived === arch);
  return (
    <>
      <div className="pair">
        {[false, true].map((a) => (
          <button
            key={String(a)}
            className={a === arch ? "primary" : ""}
            onClick={() => set(a)}
          >
            {a ? "Archived" : "Active"} (
            {movies.filter((m) => m.archived === a).length})
          </button>
        ))}
      </div>
      {arch && list.length > 0 && !synced && (
        <small>Connect and sync changes before deleting a movie.</small>
      )}
      {list.map((m) => (
        <div key={m.id}>
          <MovieCard movie={m} rows={rows} open={() => choose(m)} />
          <div className="pair mt-1">
            <button onClick={() => edit(m)}>
              <Pencil /> Edit
            </button>
            <button
              disabled={busy}
              onClick={() => save({ ...m, archived: !arch })}
            >
              {arch ? (
                <>
                  <ArchiveRestore /> Restore
                </>
              ) : (
                <>
                  <Archive /> Archive
                </>
              )}
            </button>
          </div>
          {m.archived && (
            <button
              className="delete-movie mt-1 w-full"
              disabled={busy || !synced}
              onClick={() => {
                const reports = rows.filter((r) => r.assignment_id === m.id);
                if (
                  window.confirm(
                    "Permanently delete “" +
                      m.title +
                      "” at " +
                      m.mall +
                      " · " +
                      cinemaLabel(m.cinema) +
                      " (" +
                      m.format +
                      ")?\n\n" +
                      (reports.length
                        ? "This also deletes " +
                          reports.length +
                          " daily report" +
                          (reports.length === 1 ? "" : "s") +
                          ", including any voided reports, their history and associated printouts.\n\n"
                        : "") +
                      "The app-created Google Sheets tab for this movie, including manual entries, will be deleted on sync. Manually linked tabs are kept.\n\nThis cannot be undone.",
                  )
                )
                  remove(m, reports);
              }}
            >
              <Trash2 aria-hidden="true" /> Delete movie
            </button>
          )}
        </div>
      ))}
      {!list.length && <p>No {arch ? "archived" : "active"} movies yet.</p>}
      <button className="primary" onClick={() => edit()}>
        <Plus /> Add Movie
      </button>
    </>
  );
}

export function MovieForm({
  initial,
  last,
  busy,
  save,
  cancel,
}: {
  initial?: Movie;
  last?: Movie;
  busy: boolean;
  save: (m: Movie) => void;
  cancel: () => void;
}) {
  const [m, set] = useState<Movie>(
    () =>
      initial ?? {
        id: crypto.randomUUID(),
        version: 0,
        title: "",
        mall: last?.mall ?? "",
        cinema: last?.cinema ?? "",
        checker: last?.checker ?? "",
        price: last?.price ?? 0,
        format: last?.format ?? "2D",
        sr_discount: last?.sr_discount ?? 20,
        pwd_discount: last?.pwd_discount ?? 20,
        start_date: today(),
        end_date: null,
        archived: false,
      },
  );
  function field(key: keyof Movie, label: string, type = "text") {
    const num = type === "number";
    return (
      <label>
        {label}
        <input
          type={type}
          value={key === "price" && !m.price ? "" : String(m[key] ?? "")}
          min={
            num
              ? key === "price"
                ? 0.01
                : 0
              : key === "end_date"
                ? m.start_date
                : undefined
          }
          max={key.endsWith("discount") ? 100 : undefined}
          step={num ? "0.01" : undefined}
          required={key !== "end_date"}
          pattern={type === "text" ? ".*\\S.*" : undefined}
          list={key === "format" ? "formats" : undefined}
          onChange={(e) =>
            set({ ...m, [key]: num ? Number(e.target.value) : e.target.value })
          }
        />
      </label>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save({
          ...m,
          title: m.title.trim(),
          mall: m.mall.trim(),
          checker: m.checker.trim(),
          format: m.format.trim(),
          cinema: m.cinema.trim(),
          end_date: m.end_date || null,
        });
      }}
    >
      {field("title", "Movie Name")}
      {field("mall", "Mall / Location")}
      <div className="pair">
        {field("cinema", "Cinema Number")}
        {field("format", "Format")}
      </div>
      <datalist id="formats">
        {["2D", "3D", "IMAX"].map((f) => (
          <option key={f}>{f}</option>
        ))}
      </datalist>
      {field("price", "Regular Ticket Price (₱)", "number")}
      <div className="pair">
        {field("sr_discount", "Senior discount (%)", "number")}
        {field("pwd_discount", "PWD discount (%)", "number")}
      </div>
      <aside>
        Senior ₱{money(discounted(m.price, m.sr_discount))} · PWD ₱
        {money(discounted(m.price, m.pwd_discount))}
      </aside>
      <div className="pair">
        {field("start_date", "Start Date", "date")}
        {field("end_date", "End Date (optional)", "date")}
      </div>
      {field("checker", "Checker Name")}
      <div className="pair">
        <button type="button" onClick={cancel}>
          Cancel
        </button>
        <button className="primary" disabled={busy}>
          {initial ? "Save Changes" : "Create Movie"}
        </button>
      </div>
    </form>
  );
}
