import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, sep } from "node:path";
import { randomUUID } from "node:crypto";
import {
  MAX_DOWNLOAD_BYTES,
  DOWNLOAD_RANGE_BYTES,
  MAX_FILE_BYTES,
  LEGACY_FILE_BYTES,
  MAX_PREVIEW_BYTES,
  type FileOperation,
} from "@concors/protocol";
import { WorkspaceStore } from "../workspace/store.ts";
import { FileTrash, importFile } from "./manage.ts";
import { ProjectFiles, fileError } from "./service.ts";

describe("project files", () => {
  let directory: string, root: string, workspace: WorkspaceStore, files: ProjectFiles;
  let projectId: string, epoch: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "concors-files-"));
    root = join(directory, "project");
    await mkdir(root);
    workspace = new WorkspaceStore();
    files = new ProjectFiles(workspace);
    projectId = randomUUID();
    epoch = workspace.snapshot().epoch;
    workspace.execute({
      type: "workspace.command",
      commandId: randomUUID(),
      epoch,
      operation: { kind: "project.add", projectId, directory: root, name: "Files" },
    });
    await writeFile(join(root, "hello.ts"), "export const hello = 1;\n", { mode: 0o755 });
  });
  afterEach(async () => {
    workspace.close();
    await rm(directory, { recursive: true, force: true });
  });
  it("puts the original back if copying a replacement upload fails", async () => {
    const trash = new FileTrash(join(directory, "trash"));
    await expect(
      importFile(await realpath(root), "hello.ts", join(directory, "missing"), true, trash),
    ).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(join(root, "hello.ts"), "utf8")).toBe("export const hello = 1;\n");
  });

  const request = async (operation: FileOperation) =>
    (await files.request({ type: "file.request", requestId: randomUUID(), operation })).outcome;
  const read = () => request({ kind: "read", projectId, epoch, path: "hello.ts" });

  it("lists project folders, including dotfiles, and reads text", async () => {
    await mkdir(join(root, "src"));
    await writeFile(join(root, ".env"), "EXAMPLE=demo");
    const result = await request({ kind: "list", projectId, epoch, path: "" });
    expect(result.status).toBe("listed");
    if (result.status !== "listed") throw Error("list");
    expect(result.entries[0]).toMatchObject({ name: "src", kind: "directory" });
    expect(result.entries.some((e) => e.name === ".env")).toBe(true);
    expect(await read()).toMatchObject({
      status: "read",
      file: { content: "export const hello = 1;\n" },
    });
  });
  it("creates the folders on the way only when asked", async () => {
    const create: FileOperation = {
      kind: "create",
      projectId,
      epoch,
      path: "a/b/new.ts",
      entryKind: "file",
    };
    expect((await request(create)).status).toBe("error");
    expect(await request({ ...create, parents: true })).toMatchObject({
      status: "created",
      entry: { path: "a/b/new.ts" },
    });
    expect((await request({ ...create, path: "hello.ts/x.ts", parents: true })).status).toBe(
      "error",
    );
  });
  it("renames and copies without ever replacing a file", async () => {
    await writeFile(join(root, "other.ts"), "other");
    const target = { projectId, epoch, path: "hello.ts" };
    expect((await request({ kind: "move", ...target, to: "other.ts" })).status).toBe("error");
    expect((await request({ kind: "copy", ...target, to: "other.ts" })).status).toBe("error");
    expect(await readFile(join(root, "other.ts"), "utf8")).toBe("other");
    expect((await request({ kind: "copy", ...target, to: "copy.ts" })).status).toBe("created");
    expect(await request({ kind: "move", ...target, to: "Hello.ts" })).toMatchObject({
      status: "moved",
      entry: { path: "Hello.ts" },
    });
    await expect(stat(join(root, "copy.ts"))).resolves.toBeTruthy();
  });
  it("keeps moves inside the project, out of git's files, and out of the folder itself", async () => {
    await mkdir(join(root, "folder"));
    await mkdir(join(root, ".git"));
    await symlink(directory, join(root, "link"));
    for (const [path, to] of [
      ["hello.ts", "../hello.ts"],
      ["hello.ts", "link/hello.ts"],
      ["hello.ts", ".git/hello.ts"],
      [".git", "git"],
      ["folder", "folder/inner"],
    ] as const)
      expect((await request({ kind: "move", projectId, epoch, path, to })).status).toBe("error");
  });
  it("puts a deleted folder back as it was, and refuses when its name is taken", async () => {
    await mkdir(join(root, "folder"));
    await writeFile(join(root, "folder", "inside.ts"), "kept");
    const remove = async () => {
      const outcome = await request({ kind: "delete", projectId, epoch, path: "folder" });
      if (outcome.status !== "deleted") throw Error("delete");
      return outcome.trashId;
    };
    const restore = (trashId: string) =>
      request({ kind: "restore", projectId, epoch, path: "", trashId });
    const trashId = await remove();
    await expect(stat(join(root, "folder"))).rejects.toThrow();
    expect((await restore(trashId)).status).toBe("created");
    expect(await readFile(join(root, "folder", "inside.ts"), "utf8")).toBe("kept");
    expect((await restore(trashId)).status).toBe("error");
    const again = await remove();
    await writeFile(join(root, "folder"), "in the way");
    expect((await restore(again)).status).toBe("error");
    expect(await readFile(join(root, "folder"), "utf8")).toBe("in the way");
  });
  it("copies an upload in, asking before it replaces a file", async () => {
    const uploadId = randomUUID();
    const staged = join(workspace.attachmentsDirectory, "uploads", uploadId);
    await mkdir(staged, { recursive: true });
    await writeFile(join(staged, "logo.png"), "new", { mode: 0o600 });
    const operation: FileOperation = {
      kind: "import",
      projectId,
      epoch,
      path: "public/logo.png",
      uploadId,
    };
    expect((await request(operation)).status).toBe("created");
    await writeFile(join(root, "public", "logo.png"), "old");
    expect(await request(operation)).toEqual({ status: "exists", path: "public/logo.png" });
    expect(await readFile(join(root, "public", "logo.png"), "utf8")).toBe("old");
    expect((await request({ ...operation, replace: true })).status).toBe("created");
    expect(await readFile(join(root, "public", "logo.png"), "utf8")).toBe("new");
    await rm(staged, { recursive: true });
    expect((await request({ ...operation, path: "again.png" })).status).toBe("error");
  });
  it("saves atomically, preserves executable permissions, and accepts an acknowledged-lost retry", async () => {
    const initial = await read();
    if (initial.status !== "read") throw Error("read");
    const operation: FileOperation = {
      kind: "write",
      projectId,
      epoch,
      path: "hello.ts",
      expectedRevision: initial.file.revision,
      content: "changed\n",
    };
    expect((await request(operation)).status).toBe("written");
    expect((await request(operation)).status).toBe("written");
    expect(await readFile(join(root, "hello.ts"), "utf8")).toBe("changed\n");
    if (process.platform !== "win32")
      expect((await stat(join(root, "hello.ts"))).mode & 0o777).toBe(0o755);
  });
  it("rejects stale edits from another client or agent and preserves disk content", async () => {
    const initial = await read();
    if (initial.status !== "read") throw Error("read");
    const operation: FileOperation = {
      kind: "write",
      projectId,
      epoch,
      path: "hello.ts",
      expectedRevision: initial.file.revision,
      content: "client one",
    };
    const results = await Promise.all([
      request(operation),
      request({ ...operation, content: "client two" }),
    ]);
    // Path resolution is asynchronous, so either request can reach the write queue first.
    expect(results.map((r) => r.status).sort()).toEqual(["conflict", "written"]);
    const winningContent = results[0].status === "written" ? "client one" : "client two";
    const written = results.find((result) => result.status === "written");
    expect(written).toMatchObject({ file: { content: winningContent } });
    expect(await readFile(join(root, "hello.ts"), "utf8")).toBe(winningContent);
    await writeFile(join(root, "hello.ts"), "agent update");
    expect((await request(operation)).status).toBe("conflict");
    expect(await readFile(join(root, "hello.ts"), "utf8")).toBe("agent update");
  });
  it("bounds reads, rejects binary data, and preserves UTF-8 BOM and CRLF", async () => {
    await writeFile(join(root, "hello.ts"), Buffer.alloc(MAX_FILE_BYTES + 1));
    expect(await read()).toMatchObject({ status: "error" });
    await writeFile(join(root, "hello.ts"), Buffer.from([0xff, 0xfe]));
    expect(await read()).toMatchObject({ status: "error" });
    const content = "\uFEFFconst café = 1;\r\n";
    await writeFile(join(root, "hello.ts"), content);
    expect(await read()).toMatchObject({ status: "read", file: { content } });
  });
  it("opens files up to 4 MB for a client that takes them, and 1 MB for one that does not", async () => {
    const text = "a".repeat(LEGACY_FILE_BYTES + 1);
    await writeFile(join(root, "hello.ts"), text);
    // An older app's schema would refuse a larger file, so it keeps the old limit and message.
    expect(await read()).toMatchObject({
      status: "error",
      message: "This file is larger than 1 MB, the most the editor opens.",
    });
    const large = () => request({ kind: "read", projectId, epoch, path: "hello.ts", large: true });
    const opened = await large();
    expect(opened).toMatchObject({ status: "read", file: { content: text } });
    await writeFile(join(root, "hello.ts"), "a".repeat(MAX_FILE_BYTES + 1));
    expect(await large()).toMatchObject({
      status: "error",
      message: "This file is larger than 4 MB, the most the editor opens.",
    });
    // Saving takes up to the same 4 MB.
    await writeFile(join(root, "hello.ts"), text);
    if (opened.status !== "read") throw Error("read");
    const bigger = "b".repeat(MAX_FILE_BYTES - 10);
    const saved = await request({
      kind: "write",
      projectId,
      epoch,
      path: "hello.ts",
      content: bigger,
      expectedRevision: opened.file.revision,
    });
    expect(saved).toMatchObject({ status: "written", file: { size: bigger.length } });
  });
  it("answers a check of an unchanged file without sending it again", async () => {
    const first = await read();
    if (first.status !== "read") throw Error("read");
    const check = () =>
      request({
        kind: "read",
        projectId,
        epoch,
        path: "hello.ts",
        large: true,
        known: first.file.revision,
      });
    expect(await check()).toEqual({ status: "unchanged" });
    await writeFile(join(root, "hello.ts"), "export const hello = 2;\n");
    expect(await check()).toMatchObject({
      status: "read",
      file: { content: "export const hello = 2;\n" },
    });
  });
  it("previews PDFs and images by their contents, whole and read-only", async () => {
    const preview = (path: string) => request({ kind: "preview", projectId, epoch, path });
    const pdf = Buffer.from("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<<>>\nendobj\n", "latin1");
    await writeFile(join(root, "doc.pdf"), pdf);
    expect(await preview("doc.pdf")).toEqual({
      status: "preview",
      preview: {
        path: "doc.pdf",
        mime: "application/pdf",
        data: pdf.toString("base64"),
        size: pdf.length,
      },
    });
    // The signature decides, not the name: a renamed PNG previews, renamed text does not.
    await writeFile(
      join(root, "shot.pdf"),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]),
    );
    expect(await preview("shot.pdf")).toMatchObject({ preview: { mime: "image/png" } });
    await writeFile(join(root, "notes.pdf"), "just text");
    expect(await preview("notes.pdf")).toMatchObject({
      status: "error",
      message: expect.stringContaining("PDF, PNG, JPEG, GIF and WebP"),
    });
    await writeFile(join(root, "huge.pdf"), Buffer.alloc(MAX_PREVIEW_BYTES + 1));
    expect(await preview("huge.pdf")).toMatchObject({
      status: "error",
      message: expect.stringContaining("preview limit"),
    });
    await writeFile(join(directory, "outside.pdf"), pdf);
    await symlink(join(directory, "outside.pdf"), join(root, "linked.pdf"));
    expect((await preview("linked.pdf")).status).toBe("error");
  });
  it("downloads any regular file whole, without following links or growing past the limit", async () => {
    const download = (path: string) => request({ kind: "download", projectId, epoch, path });
    const archive = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00, 0x10]);
    await writeFile(join(root, "bundle.zip"), archive);
    expect(await download("bundle.zip")).toEqual({
      status: "downloaded",
      download: { path: "bundle.zip", data: archive.toString("base64"), size: archive.length },
    });
    expect(await download("hello.ts")).toMatchObject({
      status: "downloaded",
      download: { data: Buffer.from("export const hello = 1;\n").toString("base64") },
    });
    await writeFile(join(root, "huge.bin"), Buffer.alloc(MAX_DOWNLOAD_BYTES + 1));
    expect(await download("huge.bin")).toMatchObject({
      status: "error",
      message: expect.stringContaining("download limit"),
    });
    await mkdir(join(root, "folder"));
    expect(await download("folder")).toMatchObject({ status: "error" });
    await writeFile(join(directory, "secret.txt"), "outside");
    await symlink(join(directory, "secret.txt"), join(root, "secret.txt"));
    expect((await download("secret.txt")).status).toBe("error");
    expect((await download("../secret.txt")).status).toBe("error");
  });
  it("downloads a file larger than one message in pieces, refusing one that changes between them", async () => {
    const range = (path: string, offset: number, expected?: { size: number; modified: number }) =>
      request({
        kind: "download-range",
        projectId,
        epoch,
        path,
        offset,
        length: DOWNLOAD_RANGE_BYTES,
        ...(expected ? { expected } : {}),
      });
    // Larger than the whole-file limit, which a video easily is.
    const video = Buffer.alloc(MAX_DOWNLOAD_BYTES + 3 * DOWNLOAD_RANGE_BYTES + 7);
    for (let i = 0; i < video.length; i += 4096) video[i] = (i / 4096) % 251;
    await writeFile(join(root, "launch.mp4"), video);
    const first = await range("launch.mp4", 0);
    if (first.status !== "range") throw new Error(JSON.stringify(first));
    expect(first.range.size).toBe(video.length);
    const expected = { size: first.range.size, modified: first.range.modified };
    const pieces = [Buffer.from(first.range.data, "base64")];
    for (let offset = DOWNLOAD_RANGE_BYTES; offset < video.length; offset += DOWNLOAD_RANGE_BYTES) {
      const next = await range("launch.mp4", offset, expected);
      if (next.status !== "range") throw new Error(JSON.stringify(next));
      pieces.push(Buffer.from(next.range.data, "base64"));
    }
    expect(Buffer.concat(pieces).equals(video)).toBe(true);
    // A file rewritten mid-download is refused rather than stitched from two versions.
    await writeFile(join(root, "launch.mp4"), Buffer.alloc(video.length + 1));
    expect(await range("launch.mp4", DOWNLOAD_RANGE_BYTES, expected)).toMatchObject({
      status: "error",
      message: expect.stringContaining("changed"),
    });
    await writeFile(join(directory, "secret.txt"), "outside");
    await symlink(join(directory, "secret.txt"), join(root, "linked.txt"));
    expect((await range("linked.txt", 0)).status).toBe("error");
    expect((await range("../secret.txt", 0)).status).toBe("error");
  });
  it("creates empty files and folders inside existing project directories", async () => {
    expect(
      await request({ kind: "create", projectId, epoch, path: "src", entryKind: "directory" }),
    ).toMatchObject({ status: "created", entry: { name: "src", path: "src", kind: "directory" } });
    expect((await stat(join(root, "src"))).isDirectory()).toBe(true);
    expect(
      await request({ kind: "create", projectId, epoch, path: "src/new.ts", entryKind: "file" }),
    ).toMatchObject({ status: "created", entry: { path: "src/new.ts", kind: "file" } });
    expect(await readFile(join(root, "src/new.ts"), "utf8")).toBe("");
    expect(
      await request({ kind: "create", projectId, epoch, path: ".env", entryKind: "file" }),
    ).toMatchObject({ status: "created", entry: { name: ".env", kind: "file" } });
  });
  it("never replaces existing entries when creating, including concurrent creation", async () => {
    for (const entryKind of ["file", "directory"] as const) {
      expect(
        await request({ kind: "create", projectId, epoch, path: "hello.ts", entryKind }),
      ).toMatchObject({ status: "error", message: expect.stringContaining("already exists") });
    }
    expect(await readFile(join(root, "hello.ts"), "utf8")).toBe("export const hello = 1;\n");
    const operation = {
      kind: "create",
      projectId,
      epoch,
      path: "new.txt",
      entryKind: "file",
    } as const;
    const results = await Promise.all([request(operation), request(operation)]);
    expect(results.map((r) => r.status).sort()).toEqual(["created", "error"]);
    expect(await readFile(join(root, "new.txt"), "utf8")).toBe("");
  });
  it("rejects creation outside the project, through links, or with missing parents", async () => {
    await mkdir(join(directory, "outside"));
    await symlink(
      join(directory, "outside"),
      join(root, "link"),
      process.platform === "win32" ? "junction" : "dir",
    );
    for (const entryKind of ["file", "directory"] as const) {
      for (const path of [
        "../escape",
        "..\\escape",
        join(directory, "escape"),
        "C:\\escape",
        "link/escape",
        "link",
        "missing/child",
        ".",
        "",
      ]) {
        expect((await request({ kind: "create", projectId, epoch, path, entryKind })).status).toBe(
          "error",
        );
      }
    }
    expect(
      (
        await request({
          kind: "create",
          projectId,
          epoch: randomUUID(),
          path: "stale",
          entryKind: "file",
        })
      ).status,
    ).toBe("error");
    await expect(stat(join(directory, "outside/escape"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(directory, "escape"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(root, "missing"))).rejects.toMatchObject({ code: "ENOENT" });
  });
  it("rejects traversal, absolute paths, stale epochs, missing projects, and symlink escapes", async () => {
    await writeFile(join(directory, "outside.txt"), "outside");
    for (const path of [
      "../outside.txt",
      "..\\outside.txt",
      join(directory, "outside.txt"),
      "C:\\outside.txt",
    ]) {
      expect((await request({ kind: "read", projectId, epoch, path })).status).toBe("error");
    }
    expect(
      (await request({ kind: "read", projectId, epoch: randomUUID(), path: "hello.ts" })).status,
    ).toBe("error");
    expect(
      (await request({ kind: "read", projectId: randomUUID(), epoch, path: "hello.ts" })).status,
    ).toBe("error");
    await symlink(directory, join(root, "link"), process.platform === "win32" ? "junction" : "dir");
    expect(
      (await request({ kind: "read", projectId, epoch, path: "link/outside.txt" })).status,
    ).toBe("error");
    expect((await request({ kind: "list", projectId, epoch, path: "link" })).status).toBe("error");
    await rm(join(root, "hello.ts"));
    expect(await read()).toMatchObject({
      status: "error",
      // Says where it looked: a file the agent saved elsewhere is not in this workspace.
      message: expect.stringMatching(/^Not found in .+\. It may not be written yet/),
    });
  });
});

it("says where a missing file was looked for, and that it may be outside the workspace", () => {
  const missing = Object.assign(new Error("gone"), { code: "ENOENT" });
  expect(fileError(missing, join(homedir(), "code", "app"))).toBe(
    `Not found in ~${sep}code${sep}app. It may not be written yet, or the agent saved it outside this workspace: ask it to move it here.`,
  );
  expect(fileError(missing, "/srv/app")).toContain("Not found in /srv/app.");
  expect(fileError(missing)).toContain("File or folder not found");
});
