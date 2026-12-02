/*
 * CSV files as tables (docs/pages.md): parse into rows, change a cell, and write the file back
 * the way it was written, keeping its line endings, its final newline and its quoting wherever a
 * cell did not change. Plain RFC 4180: commas, double quotes, quotes doubled inside quotes.
 */

export interface CsvTable {
  /** Every row, the header first; rows may differ in length, as files do. */
  rows: string[][];
  /** The file's line ending, kept when it is written back. */
  newline: "\n" | "\r\n";
  /** Whether the file ended with a newline. */
  trailingNewline: boolean;
}

export function parseCsv(text: string): CsvTable {
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let index = 0;
  while (index < text.length) {
    const char = text[index] ?? "";
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 2;
        continue;
      }
      if (char === '"') quoted = false;
      else cell += char;
      index++;
      continue;
    }
    if (char === '"' && cell === "") quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      if (char === "\r" && text[index + 1] === "\n") index++;
    } else cell += char;
    index++;
  }
  const trailingNewline = /\r?\n$/.test(text);
  if (cell !== "" || row.length || (!trailingNewline && text.length)) {
    row.push(cell);
    rows.push(row);
  }
  return { rows, newline, trailingNewline };
}

function quote(cell: string): string {
  return /[",\r\n]/.test(cell) || /^\s|\s$/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

export function serializeCsv(table: CsvTable): string {
  const body = table.rows.map((row) => row.map(quote).join(",")).join(table.newline);
  return table.trailingNewline && table.rows.length ? body + table.newline : body;
}

/** The table with one cell changed, growing short rows as needed. */
export function setCell(table: CsvTable, row: number, column: number, value: string): CsvTable {
  const rows = table.rows.map((cells, index) => {
    if (index !== row) return cells;
    const next = [...cells];
    while (next.length <= column) next.push("");
    next[column] = value;
    return next;
  });
  return { ...table, rows };
}

/** Changes one cell of a CSV text, leaving every other line exactly as it was written. */
export function editCsv(text: string, row: number, column: number, value: string): string {
  const table = parseCsv(text);
  const lines = splitRecords(text);
  if (lines.length !== table.rows.length) return serializeCsv(setCell(table, row, column, value));
  const next = setCell(table, row, column, value);
  return lines
    .map((line, index) =>
      index === row
        ? (next.rows[index] ?? []).map(quote).join(",") + line.ending
        : line.text + line.ending,
    )
    .join("");
}

/** The file's records as written (a quoted newline stays inside its record), with their endings. */
function splitRecords(text: string): { text: string; ending: string }[] {
  const records: { text: string; ending: string }[] = [];
  let start = 0;
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === "\n" || char === "\r")) {
      const ending = char === "\r" && text[index + 1] === "\n" ? "\r\n" : char;
      records.push({ text: text.slice(start, index), ending });
      index += ending.length - 1;
      start = index + 1;
    }
  }
  if (start < text.length) records.push({ text: text.slice(start), ending: "" });
  return records;
}

export type SortDirection = "ascending" | "descending";

/**
 * Row numbers (into `rows`, header excluded) in display order: by one column, numbers as numbers,
 * empty cells last. Sorting only orders the view; the file keeps its own order.
 */
export function sortedRows(
  rows: readonly string[][],
  sort: { column: number; direction: SortDirection } | null,
): number[] {
  const order = rows.map((_, index) => index).slice(1);
  if (!sort) return order;
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const value = (index: number) => rows[index]?.[sort.column]?.trim() ?? "";
  return order.sort((a, b) => {
    const left = value(a);
    const right = value(b);
    if (!left || !right) return left ? -1 : right ? 1 : a - b;
    const numeric =
      /^-?[\d,]*\.?\d+$/.test(left) && /^-?[\d,]*\.?\d+$/.test(right)
        ? Number(left.replace(/,/g, "")) - Number(right.replace(/,/g, ""))
        : collator.compare(left, right);
    return (sort.direction === "ascending" ? numeric : -numeric) || a - b;
  });
}
