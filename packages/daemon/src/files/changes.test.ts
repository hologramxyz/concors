import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rename, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { parseStatus, projectChanges } from "./changes.ts";

let root: string;
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "concors-changes-")));
});
afterEach(() => rm(root, { recursive: true, force: true }));

const git = (directory: string, ...args: string[]) =>
  execFileSync("git", ["-C", directory, "-c", "user.name=T", "-c", "user.email=t@t", ...args]);
async function repository(directory: string) {
  await mkdir(join(directory, "src"), { recursive: true });
  await writeFile(join(directory, "src", "kept.ts"), "1\n");
  await writeFile(join(directory, "gone.ts"), "1\n");
  git(directory, "init", "-q");
  git(directory, "add", ".");
  git(directory, "commit", "-qm", "first");
}
const changed = async (directory: string) =>
  Object.fromEntries((await projectChanges(directory)).changes.map((c) => [c.path, c.change]));

it("says there is nothing to compare with outside a repository", async () => {
  expect(await projectChanges(root)).toEqual({ repository: false, changes: [], truncated: false });
});
it("reports edits, new files in new folders and deletions, latest edit first", async () => {
  await repository(root);
  await writeFile(join(root, "src", "kept.ts"), "2\n");
  await mkdir(join(root, "new folder"));
  await writeFile(join(root, "new folder", "é.ts"), "");
  await utimes(join(root, "src", "kept.ts"), 1, 1);
  await rm(join(root, "gone.ts"));
  expect((await projectChanges(root)).changes).toEqual([
    { path: "new folder/é.ts", change: "added" },
    { path: "src/kept.ts", change: "modified" },
    { path: "gone.ts", change: "deleted" },
  ]);
});
it("names files from the project's folder when it is inside a larger repository", async () => {
  await repository(root);
  await writeFile(join(root, "src", "kept.ts"), "2\n");
  await rm(join(root, "gone.ts"));
  expect(await changed(join(root, "src"))).toEqual({ "kept.ts": "modified" });
});
it("reports every repository in a folder of repositories", async () => {
  await repository(join(root, "one"));
  await repository(join(root, "two"));
  await writeFile(join(root, "one", "src", "kept.ts"), "2\n");
  await rename(join(root, "two", "gone.ts"), join(root, "two", "moved.ts"));
  git(join(root, "two"), "add", "-A");
  expect(await changed(root)).toEqual({
    "one/src/kept.ts": "modified",
    "two/gone.ts": "deleted",
    "two/moved.ts": "added",
  });
});
it("reads conflicts and skips repositories listed as folders", () => {
  expect(parseStatus("UU both.ts\0?? vendor/\0 M a.ts\0")).toEqual([
    { path: "both.ts", change: "conflicted" },
    { path: "a.ts", change: "modified" },
  ]);
});
