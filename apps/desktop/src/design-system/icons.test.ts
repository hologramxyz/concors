import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import inventory from "./icon-inventory.json";
import { iconInventory, scanIcons } from "./icon-scan";
import { EMPTY_STATE_ICONS, ICON_GROUPS } from "./icons";

const src = fileURLToPath(new URL("..", import.meta.url));
const uses = scanIcons(src);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.(stories|test)\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe("icon system", () => {
  it("icon-inventory.json is generated from the source and up to date", () => {
    // Run `pnpm --filter @concors/desktop icons` when this fails.
    expect(inventory).toEqual(iconInventory(uses));
  });

  it("every icon the app uses is on the Icons page, in one group, and the page lists no others", () => {
    const grouped = Object.values(ICON_GROUPS).flat();
    expect(new Set(grouped).size).toBe(grouped.length);
    expect([...grouped].sort()).toEqual(inventory.map((entry) => entry.name).sort());
  });

  it("no icon passes a stroke width: one 1.5px stroke at every size", () => {
    expect(uses.filter((use) => use.strokeWidth).map((use) => `${use.file} ${use.name}`)).toEqual(
      [],
    );
  });

  it("no icon is sized outside the scale (12, 14, 16, 20)", () => {
    const off = uses
      .filter((use) => !["12", "14", "16", "20", "32", "inherits", "prop"].includes(use.size))
      .map((use) => `${use.file} ${use.name} ${use.sizeSource}`);
    expect(off).toEqual([]);
  });

  it("32 is for the listed empty states only, and each of them uses it", () => {
    const empty = uses.filter((use) => use.size === "32").map((use) => `${use.file} ${use.name}`);
    expect([...new Set(empty)].sort()).toEqual([...EMPTY_STATE_ICONS].sort());
  });

  it("icons take their colour from a text or status token, never a raw colour", () => {
    expect(uses.filter((use) => use.rawColor).map((use) => `${use.file} ${use.name}`)).toEqual([]);
  });

  it("parent rules size icons on the scale only", () => {
    const off: string[] = [];
    for (const path of sourceFiles(src)) {
      for (const m of readFileSync(path, "utf8").matchAll(
        /\[&[_>]svg[^\]]*\]:size-([\w.[\]()-]+)/g,
      ))
        if (!/^(ds-icon-(xs|sm|md|lg)|\(--ds-size-icon-(xs|sm|md|lg)\))$/.test(m[1] ?? ""))
          // The shared empty state sizes whatever icon it is given.
          if (!(path.endsWith("components/ui/empty-state.tsx") && m[1] === "ds-icon-empty"))
            off.push(`${path.slice(src.length)} ${m[0]}`);
    }
    expect(off).toEqual([]);
  });

  it("@react-symbols draws file types only", () => {
    const importers = sourceFiles(src)
      .filter((path) => /from "@react-symbols/.test(readFileSync(path, "utf8")))
      .map((path) => path.slice(src.length));
    expect(importers).toEqual(["files/file-type-icon.tsx"]);
  });
});
