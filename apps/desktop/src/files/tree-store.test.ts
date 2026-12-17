import { expect, it } from "vitest";
import { CURSOR, SELECTED, TreeStore } from "./tree-store";

it("selects everything between two rows, from either direction, keeping the first", () => {
  const store = new TreeStore();
  const rows = ["a", "b", "c", "d"];
  store.select("c");
  store.selectTo("a", rows);
  expect([...store.selected]).toEqual(["a", "b", "c"]);
  store.selectTo("d", rows);
  expect([...store.selected]).toEqual(["c", "d"]);
  store.toggle("c");
  expect([...store.selected]).toEqual(["d"]);
});
it("marks a row for any of the folders joined into it, and no other", () => {
  const store = new TreeStore();
  store.select("apps/web");
  expect(store.flags("apps", "apps/web/src")).toBe(CURSOR);
  expect(store.flags("apps", "apps/web")).toBe(CURSOR | SELECTED);
  expect(store.flags("apps/web-old", "apps/web-old")).toBe(0);
});
it("keeps folders open under their new name, and forgets deleted ones", () => {
  const store = new TreeStore();
  store.expand(["src", "src/lib", "docs"]);
  store.select("src/lib/a.ts");
  store.moved("src", "source");
  expect(store.isOpen("source/lib")).toBe(true);
  expect(store.isOpen("src")).toBe(false);
  expect(store.cursor).toBe("source/lib/a.ts");
  store.removed(["source"]);
  expect(store.isOpen("source/lib")).toBe(false);
  expect(store.isOpen("docs")).toBe(true);
  expect(store.cursor).toBeNull();
});

it("leaves out a folder that was only opened on the way to the files in it", () => {
  const store = new TreeStore();
  store.select("docs", true);
  store.toggle("docs/extra.txt");
  store.toggle("docs/notes.txt");
  expect([...store.selected]).toEqual(["docs/extra.txt", "docs/notes.txt"]);
  // Choosing the folder itself takes the place of the files it brings along.
  store.toggle("docs");
  expect([...store.selected]).toEqual(["docs"]);
  store.select("docs", true);
  store.selectTo("docs/notes.txt", ["docs", "docs/extra.txt", "docs/notes.txt"]);
  expect([...store.selected]).toEqual(["docs/extra.txt", "docs/notes.txt"]);
});
