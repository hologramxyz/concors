import { describe, expect, it } from "vitest";
import type { FileEntry } from "@concors/protocol";
import {
  ancestorsOf,
  changesByFolder,
  checkNewEntry,
  folderChain,
  isWithin,
  movedPath,
  topmost,
} from "./paths";

const entry = (path: string, kind: FileEntry["kind"] = "file"): FileEntry => ({
  path,
  kind,
  name: path.split("/").at(-1) ?? "",
});
const peek = (folders: Record<string, FileEntry[]>) => (path: string) =>
  folders[path] && { status: "listed" as const, truncated: false, entries: folders[path] };

describe("project paths", () => {
  it("tells a folder's contents from a name that only starts the same", () => {
    expect(isWithin("src", "src/a.ts")).toBe(true);
    expect(isWithin("src", "src-old/a.ts")).toBe(false);
    expect(movedPath("src-old/a.ts", "src", "lib")).toBeNull();
    expect(movedPath("src/a/b.ts", "src", "lib/src")).toBe("lib/src/a/b.ts");
    expect(topmost(["src", "src/a.ts", "src-old"])).toEqual(["src", "src-old"]);
    expect(ancestorsOf("a/b/c.ts")).toEqual(["a", "a/b"]);
  });
  it("joins folders that hold only a folder, stopping at the first with more", () => {
    const listings = peek({
      apps: [entry("apps/web", "directory"), entry("apps/.keep")],
      "apps/web": [entry("apps/web/src", "directory"), entry("apps/web/package.json")],
    });
    expect(folderChain("apps", listings, false)).toEqual(["apps", "apps/web"]);
    expect(folderChain("apps", listings, true)).toEqual(["apps"]);
  });
  it("counts changes in every folder above a file", () => {
    const counts = changesByFolder([
      { path: "a/b/one.ts", change: "added" },
      { path: "a/two.ts", change: "modified" },
    ]);
    expect(Object.fromEntries(counts)).toEqual({ a: 2, "a/b": 1 });
  });
});

describe("naming a new entry", () => {
  const listings = peek({
    "": [entry("src", "directory")],
    src: [entry("src/lib", "directory"), entry("src/main.ts")],
  });
  it("creates inside the folder, or from the project after a slash", () => {
    expect(checkNewEntry("src", "new.ts", listings)).toEqual({
      path: "src/new.ts",
      creates: [],
      exists: false,
    });
    expect(checkNewEntry("src", "/new.ts", listings)?.path).toBe("new.ts");
  });
  it("says which folders are new and when the name is taken", () => {
    expect(checkNewEntry("src", "emails/receipt/send.ts", listings)).toMatchObject({
      path: "src/emails/receipt/send.ts",
      creates: ["emails", "receipt"],
    });
    expect(checkNewEntry("src", "main.ts", listings)?.exists).toBe(true);
  });
  it("does not guess about a folder nobody opened", () => {
    expect(checkNewEntry("src", "lib/deep/a.ts", listings)).toMatchObject({
      creates: [],
      exists: false,
    });
    expect(checkNewEntry("src", " / ", listings)).toBeNull();
  });
});
