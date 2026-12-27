import type { Reading } from "./printout";
import { useEffect, useState } from "react";
import { Plus, Trash2, Copy } from "lucide-react";
import {
  calculate,
  ticketCount,
  cinemaLabel,
  latestClosing,
  shortDate,
  money,
  subtotal,
  today,
  type Movie,
  type Report,
  type Special,
} from "./domain";
import { db, message } from "./data";
import { pendingPhoto } from "./offline";

export type Draft = Partial<Report> & {
  file?: File;
  reading?: Reading;
  turns?: number;
};
export function Photo({
  file,
  path,
  turns = 0,
}: {
  file?: File;
  path?: string | null;
  turns?: number;
}) {
  const [src, set] = useState("");
  const [error, fail] = useState("");
  useEffect(() => {
    let url = "",
      active = true;
    async function show() {
      const image =
        file ??
        (path
          ? ((await pendingPhoto(path)) ??
            (navigator.onLine
              ? (await db.storage.from("printouts").download(path)).data
              : null))
          : null);
      if (!image) throw Error("Reconnect to view the saved printout.");
      if (active) {
        url = URL.createObjectURL(image);
        set(url);
      }
    }
    show().catch((e) => fail(message(e)));
    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [path, file]);
  return src ? (
    <a className="printout-frame" href={src} target="_blank" rel="noreferrer">
      <img
        className={turns % 2 ? "sideways" : undefined}
        style={{ transform: "rotate(" + turns * 90 + "deg)" }}
        src={src}
        alt="Original printout"
      />
    </a>
  ) : (
    <p>{error || "Loading printout…"}</p>
  );
}

export function Preview({
  report,
  copy,
}: {
  report: string;
  copy: (s: string) => void;
}) {
  return (
    <article>
      <div className="spread">
        <h3>Closing Report</h3>
        <button type="button" onClick={() => copy(report)}>
          <Copy /> Copy Report
        </button>
      </div>
      <pre>{report}</pre>
    </article>
  );
}
export default function Entry({
  movie: m,
  rows,
  draft,
  busy,
  save,
  copy,
  review,
}: {
  movie: Movie;
  rows: Report[];
  draft: Draft;
  busy: boolean;
  save: (row: Report, file: File | undefined, acknowledged: boolean) => void;
  copy: (s: string) => void;
  review: (d: Draft) => void;
}) {
  const { file, reading, turns = 0, ...seed } = draft;
  const [data, set] = useState<Report>(() => ({
    id: crypto.randomUUID(),
    assignment_id: m.id,
    date: today() < m.start_date ? m.start_date : today(),
    r: NaN,
    sr: NaN,
    pwd: NaN,
    screens: NaN,
    admissions: NaN,
    price: m.price,
    sr_discount: m.sr_discount,
    pwd_discount: m.pwd_discount,
    official: null,
    path: null,
    gross: 0,
    net: 0,
    tax: 0,
    version: 0,
    voided: false,
    verified: false,
    specials: [],
    adm: m.price,
    ...seed,
  }));
  const [verified, verify] = useState(false);
  const [ack, confirmMismatch] = useState(false);
  function change(patch: Partial<Report>) {
    verify(false);
    confirmMismatch(false);
    set({ ...data, ...patch });
  }
  const collision = rows.find((r) => r.date === data.date && r.id !== data.id);
  const specials = data.specials;
  const figures = calculate(data);
  const discrepancy =
    data.official !== null && money(data.official) !== money(figures.gross);
  const admissions = ticketCount(data);
  const mismatch =
    reading?.printedAdmissions !== undefined &&
    reading.printedAdmissions !== admissions;
  const netMismatch =
    reading?.printedNet !== undefined &&
    money(reading.printedNet) !== money(figures.net);
  const ready =
    Boolean(data.date) &&
    !collision &&
    [data.r, data.sr, data.pwd, data.screens, admissions].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) &&
    specials.every(
      (s) =>
        s.name.trim() &&
        s.qty > 0 &&
        Number.isInteger(s.qty) &&
        s.price >= 0 &&
        typeof s.included === "boolean",
    ) &&
    ((!discrepancy && !mismatch && !netMismatch) || ack);
  const row = {
    ...data,
    specials: specials.map((s) => ({ ...s, name: s.name.trim() })),
    verified,
    admissions,
    adm: data.price,
    gross: +figures.gross,
    tax: +figures.tax,
    net: +figures.net,
  };
  function count(
    key: "r" | "sr" | "pwd" | "screens" | "admissions",
    label: string,
  ) {
    return (
      <label>
        {label}
        <input
          type="number"
          inputMode="numeric"
          min="0"
          required
          value={Number.isFinite(data[key]) ? data[key] : ""}
          onChange={(e) => change({ [key]: e.target.valueAsNumber })}
        />
      </label>
    );
  }
  function special(s: Special, i: number) {
    function patch(p: Partial<Special>) {
      change({
        specials: specials.map((v, j) => (j === i ? { ...v, ...p } : v)),
      });
    }
    return (
      <fieldset key={i}>
        <div className="spread">
          <label>
            Category
            <input
              required
              value={s.name}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </label>
          <button
            type="button"
            aria-label="Remove special"
            onClick={() =>
              change({ specials: specials.filter((_, j) => i !== j) })
            }
          >
            <Trash2 />
          </button>
        </div>
        <div className="pair">
          <label>
            Quantity
            <input
              required
              type="number"
              min="1"
              value={s.qty || ""}
              onChange={(e) => patch({ qty: e.target.valueAsNumber })}
            />
          </label>
          <label>
            Unit price (₱)
            <input
              list="prices"
              placeholder="Free if blank"
              type="number"
              min="0"
              step="0.01"
              value={s.price}
              onFocus={(e) => e.target.select()}
              onChange={(e) => patch({ price: Number(e.target.value) })}
            />
          </label>
        </div>
        <label>
          Is the sale already in gross? Count each ticket once.
          <select
            required
            value={String(s.included)}
            onChange={(e) => patch({ included: e.target.value === "true" })}
          >
            <option value="undefined" disabled>
              Check printout
            </option>
            <option value="true">Yes, count tickets only</option>
            <option value="false">No, add to gross</option>
          </select>
        </label>
        Subtotal{" "}
        {Number.isFinite(s.price * s.qty) ? "₱" + money(subtotal(s)) : "—"}
      </fieldset>
    );
  }
  const latest = ready && verified ? latestClosing(m, row, rows) : undefined;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && verified) save(row, file, ack);
      }}
    >
      <div className="entry">
        <div className="stack">
          {(file || data.path) && (
            <article>
              <Photo file={file} path={data.path} turns={turns} />
              {reading && (
                <>
                  <aside>
                    Check the scanned figures before saving. {reading.film}
                  </aside>
                  <p>
                    Printed admissions {reading.printedAdmissions ?? "—"} · Net{" "}
                    {reading.printedNet == null
                      ? "—"
                      : "₱" + money(reading.printedNet)}
                  </p>
                  {reading.warnings.map((w, i) => (
                    <aside className="warn" key={i}>
                      {w}
                    </aside>
                  ))}
                </>
              )}
            </article>
          )}
          <article>
            <h3>{m.title}</h3>
            <small>
              {m.mall} · {cinemaLabel(m.cinema)} {m.format} · {m.checker}
            </small>
            <div className="pair">
              <label>
                Report date
                <input
                  type="date"
                  required
                  value={data.date}
                  onChange={(e) => change({ date: e.target.value })}
                />
              </label>
              {count("screens", "# of Screens")}
            </div>
            {collision && (
              <aside className="warn">
                This date already has a {collision.voided ? "voided" : "saved"}{" "}
                record.{" "}
                {collision.voided ? (
                  data.version ? (
                    "Choose another date or replace it from a new entry."
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        review({
                          ...data,
                          file,
                          reading,
                          turns,
                          id: collision.id,
                          version: collision.version,
                          price: collision.price,
                          sr_discount: collision.sr_discount,
                          pwd_discount: collision.pwd_discount,
                          voided: false,
                          verified: false,
                        })
                      }
                    >
                      Review replacement for voided report
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      review({
                        ...collision,
                        file,
                        reading,
                        turns,
                        ...(reading
                          ? {
                              r: data.r,
                              sr: data.sr,
                              pwd: data.pwd,
                              screens: data.screens,
                              specials,
                              official: data.official,
                            }
                          : {}),
                      })
                    }
                  >
                    {reading
                      ? "Review scan as correction"
                      : "Edit existing record"}
                  </button>
                )}
              </aside>
            )}
            <h3>Ticket Breakdown</h3>
            {count("r", "Regular (R)")}
            {count("sr", "Senior (SR)")}
            {count("pwd", "PWD")}
            {specials.map(special)}
            <datalist id="prices">
              <option value="0" />
              <option value="10" />
            </datalist>
            <button
              type="button"
              onClick={() =>
                change({
                  admissions: NaN,
                  specials: [
                    ...specials,
                    {
                      name: "MTRCB Pass",
                      qty: NaN,
                      price: 0,
                      included: false,
                    },
                  ],
                })
              }
            >
              <Plus /> Add Special Ticket
            </button>
            <div className="spread">
              Tickets today{" "}
              <strong>{Number.isFinite(admissions) ? admissions : "—"}</strong>
            </div>
          </article>
        </div>
        <div className="stack">
          <article>
            <h3>Daily computation</h3>
            <div className="spread">
              Admission price <b>₱{money(data.price)}</b>
            </div>
            {(["gross", "tax", "net"] as const).map((k) => (
              <div key={k} className="spread capitalize">
                {k}
                <strong>
                  {figures[k].isFinite() ? "₱" + money(figures[k]) : "—"}
                </strong>
              </div>
            ))}
            <label>
              Official gross (₱, if available)
              <input
                type="number"
                min="0"
                step="0.01"
                value={data.official ?? ""}
                onChange={(e) =>
                  change({
                    official:
                      e.target.value === "" ? null : e.target.valueAsNumber,
                  })
                }
              />
            </label>
            {(discrepancy || mismatch || netMismatch) && (
              <label className="check warn">
                <input
                  type="checkbox"
                  checked={ack}
                  onChange={(e) => {
                    verify(false);
                    confirmMismatch(e.target.checked);
                  }}
                />
                <span>
                  {discrepancy && "Gross differs. "}
                  {mismatch && "Admissions differ. "}
                  {netMismatch && "Printed net differs from the workbook. "}I
                  checked the printout and accept the calculated figures.
                </span>
              </label>
            )}
            <label className="check">
              <input
                type="checkbox"
                disabled={!ready}
                checked={verified}
                onChange={(e) => verify(e.target.checked)}
              />{" "}
              I verified all figures for this date.
            </label>
            {!ready && (
              <small>
                Complete required fields and resolve warnings to verify.
              </small>
            )}
          </article>
          {latest && (
            <>
              {latest.row.id !== row.id && (
                <p>
                  Saving {shortDate(row.date)} will update the totals and copy
                  the latest closing for {shortDate(latest.row.date)}.
                </p>
              )}
              <Preview report={latest.text} copy={copy} />
            </>
          )}
          <button
            className="primary"
            disabled={!ready || !verified || busy || m.archived}
          >
            {busy ? "Saving…" : "Save & Copy"}
          </button>
        </div>
      </div>
    </form>
  );
}
