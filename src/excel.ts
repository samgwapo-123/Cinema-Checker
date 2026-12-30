import * as XLSX from "xlsx";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import {
  dayRows,
  readSpecials,
  type Grid,
  type Quantities,
} from "./workbook.ts";
import {
  weeklyGrid,
  widths,
  rowHeight,
  runningTotals,
  summaryColor,
} from "./sheetLayout.ts";

export type ImportDay = {
  label: string;
  quantities: Partial<Quantities>;
  date?: string;
  price?: number;
  specials?: ReturnType<typeof readSpecials>;
};

// Only accept ordinary numeric entries. Never evaluate or trust uploaded formulas.
export function importDays(bytes: Uint8Array): ImportDay[] {
  if (bytes.length > 5_000_000 || bytes[0] !== 80 || bytes[1] !== 75)
    throw Error("Choose an .xlsx workbook up to 5 MB.");
  let size = 0;
  unzipSync(bytes, {
    filter(entry) {
      size += entry.originalSize;
      if (size > 30_000_000) throw Error("Workbook is too large.");
      return false;
    },
  });
  const book = XLSX.read(bytes, {
    type: "array",
    sheetRows: 4096,
    cellHTML: false,
    cellText: false,
    cellFormula: true,
  });
  const options: ImportDay[] = [];
  for (const name of book.SheetNames) {
    const sheet = book.Sheets[name];
    if (sheet.A1?.v !== "TOP GROSS") continue;
    const overflow = new Map<string, unknown[][]>();
    const weekly = sheet.A8?.v === "1ST DAY" && !!sheet.W4?.v;
    const legacy = !weekly && sheet.G4?.v !== "TDG";
    const group = weekly ? "X" : legacy ? "H" : "G";
    function ticket(n: number) {
      const values = (weekly ? "WBC" : legacy ? "ABCG" : "ABC")
        .split("")
        .map((col) => {
          const cell = sheet[col + n];
          if (cell?.f)
            throw Error("Enter extra ticket details as plain values.");
          return cell?.v;
        });
      if (
        weekly &&
        !values[0] &&
        !values[2] &&
        ["advance", "mtrcb"].includes(values[1])
      )
        return [];
      if (!legacy && sheet["D" + n]?.f === "0") values.push("Yes");
      return values;
    }
    for (let n = weekly ? 70 : 69; n <= 4096 && sheet[group + n]; n++) {
      const key = sheet[group + n].v;
      const items = overflow.get(key) ?? [];
      items.push(ticket(n));
      overflow.set(key, items);
    }
    dayRows.forEach((row, idx) => {
      if (
        ["regular", "sc", "pwd"].some((v, i) => sheet["B" + (row + i)]?.v !== v)
      )
        return;
      const values = ["C" + row, "C" + (row + 1), "C" + (row + 2)].map(
        (ref) => {
          const cell = sheet[ref];
          if (!cell?.f && (cell?.v == null || cell.v === "")) return undefined;
          if (
            cell.f ||
            cell.t !== "n" ||
            !Number.isSafeInteger(cell.v) ||
            cell.v < 0
          )
            throw Error(
              name + " " + ref + " must contain a whole ticket count.",
            );
          return cell.v as number;
        },
      );
      const serial = sheet["B" + (row - 1)]?.v;
      const date = weekly
        ? sheet["W" + (row - 1)].v
        : legacy
          ? sheet["G" + row]?.v
          : new Date((serial - 25569) * 86400000).toISOString().slice(0, 10);
      const label = sheet["A" + (row - 1)]?.v ?? "Day " + (idx + 1);
      const key = legacy || weekly ? date : label;
      const [r, sr, pwd] = values;
      const specials =
        weekly || sheet["A" + (row + 2)]?.v === "Unit price"
          ? readSpecials([3, 4, 5].map((offset) => ticket(row + offset)))
          : undefined;
      if (specials && overflow.has(key))
        specials.push(...readSpecials(overflow.get(key)!));
      if (values.every((v) => v === undefined) && !specials?.length) return;
      options.push({
        label: name + " · " + label,
        quantities: { r, sr, pwd },
        date: typeof date === "string" ? date : undefined,
        price: sheet.C1?.v,
        specials,
      });
    });
  }
  if (!options.length)
    throw Error("No daily counts found in the TOP GROSS template.");
  return options;
}

// SheetJS CE writes formulas and column widths. Supply the OOXML style table
// explicitly so that colors, number formats and editable cells survive export.
function formatted(bytes: Uint8Array, grid: Grid) {
  const files = unzipSync(bytes);
  const styles = [
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
  ];
  const path = "xl/worksheets/sheet1.xml";
  const sheet = strFromU8(files[path]).replace(
    /<c r="([A-M]\d+)"/g,
    (tag, ref: string) => {
      const cell = grid[ref];
      if (!cell) return tag;
      const { money } = cell;
      const n = Number(ref.slice(1));
      const unlocked = dayRows.some(
        (row) =>
          (n >= row && n < row + 3 && ref[0] === "C") ||
          (n >= row + 3 && n < row + 6 && "BC".includes(ref[0])),
      );
      const style = unlocked ? "input" : cell.style;
      const font =
        style === "day"
          ? 2
          : style === "heading" ||
              ((style === "total" || n === 69) && ref[0] === "B")
            ? 1
            : 0;
      const color = summaryColor(n, ref.charCodeAt(0) - 65);
      const fill =
        color === "EA9999" ? 4 : color === "93C47D" ? 3 : color ? 2 : 0;
      const border = style === "total" ? 1 : 0;
      const xf =
        '<xf xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1" applyNumberFormat="1" applyProtection="1" fontId="' +
        font +
        '" numFmtId="' +
        (money
          ? ref[0] <= "F" &&
            (n === 67 || dayRows.some((d) => n >= d + 3 && n <= d + 5))
            ? 165
            : 4
          : ref === "C67"
            ? 166
            : 0) +
        '" fillId="' +
        fill +
        '" borderId="' +
        border +
        '">' +
        (style === "center" || (n === 63 && "CDEF".includes(ref[0]))
          ? '<alignment horizontal="center"/>'
          : "") +
        '<protection locked="' +
        (style === "input" ? 0 : 1) +
        '"/></xf>';
      if (!styles.includes(xf)) styles.push(xf);
      return tag + ' s="' + styles.indexOf(xf) + '"';
    },
  );
  files[path] = strToU8(sheet);
  files["xl/styles.xml"] =
    strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="165" formatCode="#,##0.00;-#,##0.00;;@"/><numFmt numFmtId="166" formatCode="0;-0;;@"/></numFmts>
<fonts count="3">
<font><sz val="11"/><name val="Aptos Narrow"/></font>
<font><b/><sz val="11"/><name val="Aptos Narrow"/></font>
<font><sz val="16"/><color rgb="FFFF0000"/><name val="Aptos Narrow"/></font>
</fonts>
<fills count="5">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFC1E4F5"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF93C47D"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFEA9999"/></patternFill></fill>
</fills>
<borders count="2"><border/><border><bottom style="thin"><color rgb="FF000000"/></bottom></border></borders>
<cellStyleXfs count="1">${styles[0]}</cellStyleXfs>
<cellXfs count="${styles.length}">${styles.join("")}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`);
  return zipSync(files);
}

export function exportWeek(source: Grid) {
  const { grid, last } = weeklyGrid(source);
  const cells: Grid = runningTotals(0, !!grid.E2);
  for (let n = 12; n <= 58; n++)
    if (summaryColor(n, 7))
      for (const c of "HIJKLM")
        cells[c + n] ??= { style: "plain", money: false };
  for (const [key, cell] of Object.entries(grid)) {
    const col = key[0];
    cells[(col === "G" ? "W" : col === "H" ? "X" : col) + key.slice(1)] = cell;
  }
  const length = last + 1;
  for (let n = 1; n <= length; n++)
    for (const c of "ABCDEF") {
      const cell = (cells[c + n] ??= { style: "plain", money: false });
      if (dayRows.includes(n - 6)) cell.style = "total";
    }
  const book = XLSX.utils.book_new();
  const sheet: XLSX.WorkSheet = {
    "!ref": "A1:X" + length,
    "!cols": widths.slice(0, 24).map((wpx, i) => ({ wpx, hidden: i >= 13 })),
    "!rows": Array.from({ length }, (_, i) => ({ hpx: rowHeight(i + 1) })),
    "!protect": {},
  };
  for (const [ref, c] of Object.entries(cells)) {
    sheet[ref] = c.date
      ? { t: "n", v: Date.parse(c.date) / 86400000 + 25569 }
      : c.formula
        ? { t: "n", f: c.formula }
        : { t: typeof c.value === "number" ? "n" : "s", v: c.value ?? "" };
  }
  XLSX.utils.book_append_sheet(book, sheet, "TOP GROSS");
  return formatted(
    new Uint8Array(XLSX.write(book, { bookType: "xlsx", type: "array" })),
    cells,
  );
}
