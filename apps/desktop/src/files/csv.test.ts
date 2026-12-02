import { describe, expect, it } from "vitest";
import { editCsv, parseCsv, serializeCsv, setCell, sortedRows } from "./csv";

describe("CSV tables", () => {
  it("reads quotes, commas and newlines inside cells", () => {
    const table = parseCsv('name,notes\r\nAva,"says ""hi"", twice"\r\nBo,"two\r\nlines"\r\n');
    expect(table.rows).toEqual([
      ["name", "notes"],
      ["Ava", 'says "hi", twice'],
      ["Bo", "two\r\nlines"],
    ]);
    expect(table.newline).toBe("\r\n");
    expect(serializeCsv(table)).toBe(
      'name,notes\r\nAva,"says ""hi"", twice"\r\nBo,"two\r\nlines"\r\n',
    );
  });

  it("keeps a file without a final newline that way", () => {
    const table = parseCsv("a,b\n1,2");
    expect(table.rows).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(serializeCsv(setCell(table, 1, 1, "3"))).toBe("a,b\n1,3");
  });

  it("changes one cell and leaves every other line as written", () => {
    const text = 'id,"name"\n1,"Ava"\n2,Bo\n';
    expect(editCsv(text, 2, 1, "Bo, Jr.")).toBe('id,"name"\n1,"Ava"\n2,"Bo, Jr."\n');
    expect(editCsv("a\n1\n", 1, 2, "x")).toBe("a\n1,,x\n");
  });

  it("sorts rows by a column, numbers as numbers and blanks last, without moving the header", () => {
    const rows = [
      ["plan", "price"],
      ["Pro", "29"],
      ["Free", ""],
      ["Team", "159"],
      ["Solo", "9"],
    ];
    expect(sortedRows(rows, { column: 1, direction: "ascending" })).toEqual([4, 1, 3, 2]);
    expect(sortedRows(rows, { column: 1, direction: "descending" })).toEqual([3, 1, 4, 2]);
    expect(sortedRows(rows, { column: 0, direction: "ascending" })).toEqual([2, 1, 4, 3]);
    expect(sortedRows(rows, null)).toEqual([1, 2, 3, 4]);
  });
});
