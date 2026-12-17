import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileSearch, matchPath, rankFiles } from "./search.ts";

const names = (paths: string[], query: string, hidden = false) =>
  rankFiles(paths, query, hidden).files.map((file) => file.path);

describe("ranking files", () => {
  const project = [
    "web/src/checkout/order-summary.tsx",
    "web/src/checkout/address-form.tsx",
    "packages/orders/index.ts",
    "packages/api/orders.ts",
    "docs/reordering.md",
    ".env.local",
  ];
  it("puts names that start with the text first, then names holding it, then folders", () => {
    expect(names(project, "order")).toEqual([
      "packages/api/orders.ts",
      "web/src/checkout/order-summary.tsx",
      "docs/reordering.md",
      "packages/orders/index.ts",
    ]);
  });
  it("accepts skipped letters and folders", () => {
    expect(names(project, "ordsum")).toEqual(["web/src/checkout/order-summary.tsx"]);
    expect(names(project, "check/ord")[0]).toBe("web/src/checkout/order-summary.tsx");
    expect(names(project, "Address Form")).toEqual(["web/src/checkout/address-form.tsx"]);
  });
  it("marks exactly the letters that matched", () => {
    const path = "web/src/checkout/order-summary.tsx";
    const match = matchPath(path, "osum");
    expect(match?.positions.map((position) => path[position]).join("")).toBe("osum");
    expect(match?.positions[1]).toBe(path.indexOf("summary"));
  });
  it("counts hidden matches instead of listing them, until asked", () => {
    expect(rankFiles(project, "env", false)).toMatchObject({ files: [], hidden: 1 });
    expect(names(project, "env", true)).toEqual([".env.local"]);
  });
});

describe("searching a folder", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "concors-search-"));
    for (const folder of ["src/deep", "node_modules/pkg", ".git"])
      await mkdir(join(root, folder), { recursive: true });
    for (const file of [
      "src/deep/target.ts",
      "node_modules/pkg/target.ts",
      ".git/target",
      "target.md",
    ])
      await writeFile(join(root, file), "");
  });
  afterEach(() => rm(root, { recursive: true, force: true }));
  it("finds files in folders nobody opened, leaving out installed packages", async () => {
    const found = await new FileSearch().find(root, root, "target", true);
    expect(found.files.map((file) => file.path)).toEqual(["target.md", "src/deep/target.ts"]);
    expect(found.partial).toBe(false);
  });
  it("stays inside one folder, and still names files from the project", async () => {
    const found = await new FileSearch().find(root, join(root, "src"), "target", false);
    expect(found.files).toEqual([
      { path: "src/deep/target.ts", positions: [9, 10, 11, 12, 13, 14] },
    ]);
  });
  it("sees a new file once told something changed", async () => {
    const search = new FileSearch();
    await search.find(root, root, "fresh", false);
    await writeFile(join(root, "fresh.ts"), "");
    expect((await search.find(root, root, "fresh", false)).total).toBe(0);
    search.forget();
    expect((await search.find(root, root, "fresh", false)).total).toBe(1);
  });
});
