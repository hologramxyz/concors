import { mkdir, mkdtemp, realpath, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { MAX_LOCATED_FILES } from "@concors/protocol";
import { locateProjectFile } from "./locate.ts";

let root: string;
let outside: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "concors-locate-"));
  outside = await mkdtemp(join(tmpdir(), "concors-locate-outside-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});
async function file(path: string, modified?: number) {
  const full = join(root, path);
  await mkdir(join(full, ".."), { recursive: true });
  await writeFile(full, "x");
  if (modified) await utimes(full, modified, modified);
}

it("answers with the path itself when it exists, even if another copy is newer", async () => {
  await file("clips/a.mp4", 1000);
  await file("render/clips/a.mp4", 2000);
  expect(await locateProjectFile(root, "clips/a.mp4")).toEqual(["clips/a.mp4"]);
});

it("finds a path written relative to a folder the agent moved into", async () => {
  await file("render/out/clips/a.mp4");
  expect(await locateProjectFile(root, "clips/a.mp4")).toEqual(["render/out/clips/a.mp4"]);
});

it("does not treat a partial search as a complete list of candidates", async () => {
  await file("a/report.html");
  await file("b/report.html");
  expect(await locateProjectFile(root, "report.html", { entries: 3 })).toHaveLength(1);
  expect(
    await locateProjectFile(root, "report.html", { entries: 3, requireComplete: true }),
  ).toEqual([]);
});

it("puts the newest match first", async () => {
  await file("old/clips/a.mp4", 1000);
  await file("new/clips/a.mp4", 2000);
  expect(await locateProjectFile(root, "clips/a.mp4")).toEqual([
    "new/clips/a.mp4",
    "old/clips/a.mp4",
  ]);
});

it("matches whole path segments, not the tail of a name", async () => {
  await file("x/myclips/a.mp4");
  await file("x/clips/aa.mp4");
  expect(await locateProjectFile(root, "clips/a.mp4")).toEqual([]);
});

it("answers with nothing when nothing matches", async () => {
  await file("render/b.mp4");
  expect(await locateProjectFile(root, "a.mp4")).toEqual([]);
});

it("skips dependency folders, and does not follow links out of the project", async () => {
  await file("node_modules/pkg/clips/a.mp4");
  await writeFile(join(outside, "a.mp4"), "secret");
  await symlink(outside, join(root, "link"), process.platform === "win32" ? "junction" : "dir");
  expect(await locateProjectFile(root, "a.mp4")).toEqual([]);
});

it("refuses a path that climbs out of the project", async () => {
  await expect(locateProjectFile(root, "../a.mp4")).rejects.toThrow("inside this project");
});

it("gives up at its limit instead of walking a huge tree", async () => {
  await file("a/b/c/d/clip.mp4");
  expect(await locateProjectFile(root, "clip.mp4", { entries: 2 })).toEqual([]);
});

it("returns a bounded list", async () => {
  for (let index = 0; index < MAX_LOCATED_FILES + 2; index++) await file(`d${index}/a.mp4`);
  expect(await locateProjectFile(root, "a.mp4")).toHaveLength(MAX_LOCATED_FILES);
});

it("searches build output and caches last, so they cannot use up the search first", async () => {
  // A big build folder met first would end a bounded search before the agent's own folder.
  for (let index = 0; index < 20; index++) await file(`dist/chunk-${index}.js`);
  await file("recordings/walkthrough.mp4");
  expect(await locateProjectFile(root, "walkthrough.mp4", { entries: 6 })).toEqual([
    "recordings/walkthrough.mp4",
  ]);
  // Last, not never: a file an agent points at inside build output is still found.
  await file("dist/app.zip");
  expect(await locateProjectFile(root, "app.zip")).toEqual(["dist/app.zip"]);
});

it("searches hidden and system folders last, so a project in the home folder finds its files", async () => {
  // A home folder's tool caches met first would end a bounded search before the agent's folder.
  for (let index = 0; index < 20; index++) {
    await file(`.npm/_cacache/entry-${index}`);
    await file(`Library/Caches/entry-${index}`);
  }
  await file("repos/app/demos/today-demo.html");
  expect(await locateProjectFile(root, "today-demo.html", { entries: 12, home: root })).toEqual([
    "repos/app/demos/today-demo.html",
  ]);
  // Last, not never: a file an agent writes into a hidden folder is still found.
  await file(".notes/plan.md");
  expect(await locateProjectFile(root, "plan.md", { home: root })).toEqual([".notes/plan.md"]);
});

it("keeps a repository's hidden folders in the first pass", async () => {
  // Shallow in `.github`, deep in `src`: found first whatever order the folder is read in,
  // unless hidden folders wait for the second pass.
  await file(".github/workflows/ci.yml");
  for (let index = 0; index < 40; index++) await file(`src/a/b/c/module-${index}.ts`);
  expect(await locateProjectFile(root, "ci.yml", { entries: 20 })).toEqual([
    ".github/workflows/ci.yml",
  ]);
});

it("treats a home folder reached through a link as home", async () => {
  for (let index = 0; index < 20; index++) await file(`.npm/_cacache/entry-${index}`);
  await file("repos/app/demos/today-demo.html");
  const alias = join(outside, "home");
  await symlink(root, alias);
  expect(
    await locateProjectFile(await realpath(root), "today-demo.html", { entries: 12, home: alias }),
  ).toEqual(["repos/app/demos/today-demo.html"]);
});
