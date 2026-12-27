import * as XLSX from "xlsx";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import {
  columns,
  dayRows,
  lastRow,
  readSpecials,
  type Grid,
  type Quantities,
} from "./workbook.ts";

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
    const legacy = sheet.G4?.v !== "TDG";
    const group = legacy ? "H" : "G";
    function ticket(n: number) {
      const values = (legacy ? "ABCG" : "ABC").split("").map((col) => {
        const cell = sheet[col + n];
        if (cell?.f) throw Error("Enter extra ticket details as plain values.");
        return cell?.v;
      });
      // New sheets mark sales counted elsewhere with a protected zero gross.
      if (!legacy && sheet["D" + n]?.f === "0") values.push("Yes");
      return values;
    }
    for (let n = 69; n <= 4096 && sheet[group + n]; n++) {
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
      const date = legacy
        ? sheet["G" + row]?.v
        : new Date((serial - 25569) * 86400000).toISOString().slice(0, 10);
      const label = sheet["A" + (row - 1)]?.v ?? "Day " + (idx + 1);
      const key = legacy ? date : label;
      const [r, sr, pwd] = values;
      const specials =
        sheet["A" + (row + 2)]?.v === "Unit price"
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
    /<c r="([A-I]\d+)"/g,
    (tag, ref: string) => {
      const cell = grid[ref];
      if (!cell) return tag;
      const { money } = cell;
      const n = Number(ref.slice(1));
      const unlocked = dayRows.some(
        (row) =>
          (n >= row && n < row + 3 && ref[0] === "C") ||
          (n >= row + 3 && n < row + 6 && "ABC".includes(ref[0])),
      );
      const style = unlocked ? "input" : cell.style;
      const font =
        style === "day"
          ? 2
          : style === "heading" || (style === "total" && ref[0] === "B")
            ? 1
            : 0;
      const fill = style === "summary" ? 2 : style === "input" ? 3 : 0;
      const border = style === "total" ? 1 : 0;
      const xf =
        '<xf xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1" applyNumberFormat="1" applyProtection="1" fontId="' +
        font +
        '" numFmtId="' +
        (cell.date ? 164 : money ? 4 : 0) +
        '" fillId="' +
        fill +
        '" borderId="' +
        border +
        '">' +
        (style === "center" ? '<alignment horizontal="center"/>' : "") +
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
<numFmts count="1"><numFmt numFmtId="164" formatCode="mm/dd/yy"/></numFmts>
<fonts count="3">
<font><sz val="11"/><name val="Aptos Narrow"/></font>
<font><b/><sz val="11"/><name val="Aptos Narrow"/></font>
<font><sz val="16"/><color rgb="FFFF0000"/><name val="Aptos Narrow"/></font>
</fonts>
<fills count="4">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFC1E4F5"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFD6F8DE"/></patternFill></fill>
</fills>
<borders count="2"><border/><border><bottom style="thin"><color rgb="FF000000"/></bottom></border></borders>
<cellStyleXfs count="1">${styles[0]}</cellStyleXfs>
<cellXfs count="${styles.length}">${styles.join("")}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`);
  return zipSync(files);
}

export function exportWeek(cells: Grid) {
  const book = XLSX.utils.book_new();
  const sheet: XLSX.WorkSheet = {
    "!ref": "A1:I" + lastRow(cells),
    "!cols": columns.map((width) => ({ width })),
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
