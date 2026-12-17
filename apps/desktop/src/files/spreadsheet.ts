import { read, utils, type ParsingOptions, type WorkBook, type WorkSheet } from "xlsx";

const MAX_ROWS = 250;
const MAX_COLUMNS = 64;
interface Spreadsheet {
  sheetNames: string[];
  limitNotice?: string;
  readSheet: (name: string) => WorkSheet | undefined;
}

function openedWorkbook(book: WorkBook): Spreadsheet {
  if (!book.SheetNames.length) throw new Error("No worksheets");
  return { sheetNames: book.SheetNames, readSheet: (name) => book.Sheets[name] };
}

function csvDelimiter(text: string) {
  let quoted = false;
  let commas = 0;
  let semicolons = 0;
  for (const char of text.trimStart()) {
    if (char === '"') quoted = !quoted;
    if (quoted) continue;
    if (char === "\r" || char === "\n") break;
    if (char === ",") commas++;
    if (char === ";") semicolons++;
  }
  return semicolons > commas ? ";" : ",";
}

export function readSpreadsheet(data: Uint8Array | string, path: string): Spreadsheet {
  if (/\.(csv|tsv)$/i.test(path)) {
    const encoding =
      typeof data === "string"
        ? null
        : data[0] === 0xff && data[1] === 0xfe
          ? "utf-16le"
          : data[0] === 0xfe && data[1] === 0xff
            ? "utf-16be"
            : "utf-8";
    const text =
      typeof data === "string"
        ? data.replace(/^\uFEFF/, "")
        : new TextDecoder(encoding ?? "utf-8", { fatal: true }).decode(data);
    if (text.includes("\0")) throw new Error("Not delimited text");
    // Excel's separator directive makes the parser treat the file as delimited text even
    // if the first value resembles another format's signature.
    const delimited = /^sep=.[\r\n]/.test(text)
      ? text
      : `sep=${/\.tsv$/i.test(path) ? "\t" : csvDelimiter(text)}\n${text}`;
    return openedWorkbook(
      read(delimited, { type: "string", raw: true, dense: true, sheetRows: MAX_ROWS + 1 }),
    );
  }

  if (typeof data === "string") throw new Error("Not a workbook");
  const signature = [...data.subarray(0, 4)].join(",");
  const zip = signature === "80,75,3,4";
  const compound = signature === "208,207,17,224";
  const biff = data[0] === 9 && [0, 2, 4, 8].includes(data[1] ?? -1);
  if (!zip && (!/\.xls$/i.test(path) || (!compound && !biff))) throw new Error("Not a workbook");

  const options: ParsingOptions = {
    type: "array",
    dense: true,
    cellHTML: false,
    cellFormula: false,
  };
  // SheetJS only honors the sheet filter in its Excel ZIP reader, not for BIFF or ODS.
  if (!zip || !/\.(xlsx|xlsm|xlsb)$/i.test(path)) return openedWorkbook(read(data, options));

  const { SheetNames: sheetNames } = read(data, { ...options, bookSheets: true });
  if (!sheetNames?.length) throw new Error("No worksheets");
  return {
    sheetNames,
    // A dimensionless Excel export may have more data after a gap. A bounded
    // parse cannot tell a complete short sheet from a prefix of a sparse one.
    limitNotice: `Preview limited to ${MAX_ROWS} rows and ${MAX_COLUMNS} columns. Open the original for all data.`,
    readSheet: (name) => {
      const sheets = sheetNames.indexOf(name);
      if (sheets < 0) return undefined;
      const load = (sheetRows = 0) => read(data, { ...options, sheets, sheetRows }).Sheets[name];
      const sheet = load(MAX_ROWS + 1);
      if (!sheet) return undefined;
      const range = sheet["!fullref"] ?? sheet["!ref"];
      // The parser's limit is an absolute row number, not relative to the used range.
      // Some exports omit the range, so an empty limited read can't rule out later cells.
      if (!range) return load();
      const firstRow = utils.decode_range(range).s.r;
      return firstRow > 0 ? load(firstRow + MAX_ROWS + 1) : sheet;
    },
  };
}

export function sheetPreview(sheet: WorkSheet | undefined) {
  if (!sheet?.["!ref"]) return null;
  const used = utils.decode_range(sheet["!ref"]);
  const full = utils.decode_range(sheet["!fullref"] ?? sheet["!ref"]);
  const end = {
    r: Math.min(used.e.r, used.s.r + MAX_ROWS - 1),
    c: Math.min(used.e.c, used.s.c + MAX_COLUMNS - 1),
  };
  const rows = utils.sheet_to_json<string[]>(sheet, {
    header: 1,
    raw: false,
    defval: "",
    range: { s: used.s, e: end },
  });
  return {
    rows,
    firstRow: used.s.r + 1,
    columns: Array.from({ length: end.c - used.s.c + 1 }, (_, i) => utils.encode_col(used.s.c + i)),
    truncated: full.e.r > end.r || full.e.c > end.c,
  };
}
