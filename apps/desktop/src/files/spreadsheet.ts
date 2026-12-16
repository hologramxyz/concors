import { read, utils, type WorkSheet } from "xlsx";

const MAX_ROWS = 250;
const MAX_COLUMNS = 64;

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

export function readSpreadsheet(data: Uint8Array | string, path: string) {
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
    return read(delimited, { type: "string", raw: true, dense: true, sheetRows: MAX_ROWS + 1 });
  }

  if (typeof data === "string") throw new Error("Not a workbook");
  const signature = [...data.subarray(0, 4)].join(",");
  const zip = signature === "80,75,3,4";
  const compound = signature === "208,207,17,224";
  const biff = data[0] === 9 && [0, 2, 4, 8].includes(data[1] ?? -1);
  if (!zip && (!/\.xls$/i.test(path) || (!compound && !biff))) throw new Error("Not a workbook");

  const book = read(data, {
    type: "array",
    dense: true,
    cellHTML: false,
    cellFormula: false,
  });
  if (!book.SheetNames.length) throw new Error("No worksheets");
  return book;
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
