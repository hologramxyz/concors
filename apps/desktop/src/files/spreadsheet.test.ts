import { expect, it } from "vitest";
import { utils, write } from "xlsx";
import { readSpreadsheet, sheetPreview } from "./spreadsheet";

it.each(["xlsx", "xls", "ods"] as const)("opens a multi-sheet %s workbook", (bookType) => {
  const book = utils.book_new();
  utils.book_append_sheet(
    book,
    utils.aoa_to_sheet([
      ["Name", "Amount"],
      ["Lunch", 18],
    ]),
    "May",
  );
  utils.book_append_sheet(book, utils.aoa_to_sheet([["Train", 42]]), "June");
  const data = new Uint8Array(write(book, { type: "array", bookType }));
  const preview = readSpreadsheet(data, `expenses.${bookType}`);
  expect(preview.sheetNames).toEqual(["May", "June"]);
  expect(sheetPreview(preview.readSheet("June"))?.rows).toEqual([["Train", "42"]]);
});

it("keeps quoted fields and leading zeros in CSV and supports UTF-16 TSV", () => {
  const csv = readSpreadsheet('<Item>,SKU\n"Chai, large",00012', "menu.csv");
  expect(sheetPreview(csv.readSheet(csv.sheetNames[0] ?? ""))?.rows).toEqual([
    ["<Item>", "SKU"],
    ["Chai, large", "00012"],
  ]);
  const tsv = readSpreadsheet(Buffer.from("\uFEFFItem\tPrice\nCafé\t5.50", "utf16le"), "menu.tsv");
  expect(sheetPreview(tsv.readSheet(tsv.sheetNames[0] ?? ""))?.rows[1]).toEqual(["Café", "5.50"]);
});

it("detects semicolon-separated Excel exports without counting delimiters inside quotes", () => {
  const csv = readSpreadsheet('"Item, size, type";Price\n"Tea; large";1,50', "menu.csv");
  expect(sheetPreview(csv.readSheet(csv.sheetNames[0] ?? ""))?.rows).toEqual([
    ["Item, size, type", "Price"],
    ["Tea; large", "1,50"],
  ]);
});

it("bounds the visible grid and keeps blank columns and source row numbers", () => {
  const sheet = utils.aoa_to_sheet([["Note"]], { dense: true });
  sheet["!ref"] = "C5:XFD1048576";
  const preview = sheetPreview(sheet);
  expect(preview?.rows).toHaveLength(250);
  expect(preview?.columns).toHaveLength(64);
  expect(preview?.firstRow).toBe(5);
  expect(preview?.columns[0]).toBe("C");
  expect(preview?.truncated).toBe(true);
});

it("previews a workbook whose used range starts well below the first row", () => {
  const book = utils.book_new();
  const sheet = utils.aoa_to_sheet([]);
  utils.sheet_add_aoa(sheet, [["Category"], ["Research"]], { origin: "C300" });
  sheet["!ref"] = "C300:C301";
  utils.book_append_sheet(book, sheet, "Late start");
  const data = new Uint8Array(write(book, { type: "array", bookType: "xlsx" }));
  const preview = sheetPreview(readSpreadsheet(data, "late.xlsx").readSheet("Late start"));
  expect(preview).toMatchObject({
    rows: [["Category"], ["Research"]],
    firstRow: 300,
    columns: ["C"],
    truncated: false,
  });
});

it("limits the selected Excel worksheet's parsed rows and visible columns", () => {
  const book = utils.book_new();
  utils.book_append_sheet(book, utils.aoa_to_sheet([["Other sheet"]]), "Overview");
  const data = utils.aoa_to_sheet(Array.from({ length: 500 }, (_, i) => [i]));
  utils.sheet_add_aoa(data, [["Outside the visible columns"]], { origin: "BS1" });
  utils.book_append_sheet(book, data, "Orders");
  const spreadsheet = readSpreadsheet(
    new Uint8Array(write(book, { type: "array", bookType: "xlsx" })),
    "orders.xlsx",
  );
  const sheet = spreadsheet.readSheet("Orders");
  expect(sheet?.["!ref"]).toBe("A1:BS251");
  expect(sheet?.["!fullref"]).toBe("A1:BS500");
  const preview = sheetPreview(sheet);
  expect(preview?.rows).toHaveLength(250);
  expect(preview?.columns).toHaveLength(64);
  expect(preview?.truncated).toBe(true);
});

it("rejects a text file named as an Excel workbook", () => {
  expect(() => readSpreadsheet(new TextEncoder().encode("not Excel"), "fake.xlsx")).toThrow();
});
