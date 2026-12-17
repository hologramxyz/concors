import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, opendir, realpath, rename, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, relative, sep } from "node:path";
import { projectChanges } from "./changes.ts";
import { locateProjectFile } from "./locate.ts";
import { FileTrash, copyEntry, createFolders, importFile, moveEntry } from "./manage.ts";
import { projectPath, resolveProjectPath } from "./paths.ts";
import { readProjectIcon } from "./project-icon.ts";
import { FileSearch } from "./search.ts";
import { readProjectDownload, readProjectPreview, readProjectRange } from "./preview.ts";
import {
  MAX_DIRECTORY_ENTRIES,
  MAX_FILE_BYTES,
  LEGACY_FILE_BYTES,
  type FileEntry,
  type FileRequest,
  type FileResult,
  type ProjectFile,
} from "@concors/protocol";
import { stagedUpload } from "../agents/attachments.ts";
import type { WorkspaceStore } from "../workspace/store.ts";

class FileConflict extends Error {}
const revision = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Reads/writes run on the machine hosting the project, through its existing connection. */
export class ProjectFiles {
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly workspace: WorkspaceStore;
  private readonly search = new FileSearch();
  private readonly trash: FileTrash;
  constructor(workspace: WorkspaceStore) {
    this.workspace = workspace;
    const attachments = workspace.attachmentsDirectory;
    this.trash = new FileTrash(
      basename(attachments) === "attachments"
        ? join(dirname(attachments), "trash")
        : attachments + "-trash",
    );
  }

  async request(request: FileRequest): Promise<FileResult> {
    // Named in a "not found", so it says where the file was looked for.
    let searched: string | undefined;
    try {
      const operation = request.operation;
      const snapshot = this.workspace.snapshot();
      if (snapshot.epoch !== operation.epoch)
        throw new Error("Machine state changed. Reconnect before opening files.");
      const project = snapshot.projects.find((item) => item.id === operation.projectId);
      if (!project) throw new Error("Project is no longer available.");
      const root = await realpath(this.workspace.fileDirectory(project.id, operation.directory));
      searched = root;
      if (operation.kind === "project-icon")
        return {
          type: "file.result",
          requestId: request.requestId,
          outcome: { status: "project-icon", icon: await readProjectIcon(root) },
        };
      if (operation.kind === "create") {
        const entry = await createProjectEntry(
          root,
          operation.path,
          operation.entryKind,
          operation.parents,
        );
        this.search.forget();
        return {
          type: "file.result",
          requestId: request.requestId,
          outcome: { status: "created", entry },
        };
      }
      if (operation.kind === "locate")
        return {
          type: "file.result",
          requestId: request.requestId,
          outcome: { status: "located", paths: await locateProjectFile(root, operation.path) },
        };
      const managed = await this.manage(root, operation);
      if (managed) return { type: "file.result", requestId: request.requestId, outcome: managed };
      const file = await resolveProjectPath(root, operation.path);
      let outcome: FileResult["outcome"];
      if (operation.kind === "list") {
        const entries: FileEntry[] = [];
        let truncated = false;
        for await (const entry of await opendir(file)) {
          if (entries.length === MAX_DIRECTORY_ENTRIES) {
            truncated = true;
            break;
          }
          entries.push({
            name: entry.name,
            path: relative(root, join(file, entry.name)).split(sep).join("/"),
            kind: entry.isSymbolicLink()
              ? "symlink"
              : entry.isDirectory()
                ? "directory"
                : entry.isFile()
                  ? "file"
                  : "other",
          });
        }
        entries.sort(
          (a, b) =>
            Number(b.kind === "directory") - Number(a.kind === "directory") ||
            a.name.localeCompare(b.name),
        );
        outcome = { status: "listed", entries, truncated };
      } else if (operation.kind === "search") {
        outcome = {
          status: "found",
          ...(await this.search.find(root, file, operation.query, operation.hidden ?? false)),
        };
      } else if (operation.kind === "changes") {
        outcome = { status: "changes", ...(await projectChanges(root)) };
      } else if (operation.kind === "read") {
        const read = await readProjectFile(
          file,
          operation.path,
          operation.large ? MAX_FILE_BYTES : LEGACY_FILE_BYTES,
        );
        outcome =
          operation.known && operation.known === read.revision
            ? { status: "unchanged" }
            : { status: "read", file: read };
      } else if (operation.kind === "preview") {
        outcome = { status: "preview", preview: await readProjectPreview(file, operation.path) };
      } else if (operation.kind === "download") {
        outcome = {
          status: "downloaded",
          download: await readProjectDownload(file, operation.path),
        };
      } else if (operation.kind === "download-range") {
        outcome = {
          status: "range",
          range: await readProjectRange(
            file,
            operation.path,
            operation.offset,
            operation.length,
            operation.expected,
          ),
        };
      } else if (operation.kind !== "write") {
        throw new Error("This machine cannot do that yet. Update it and try again.");
      } else {
        const previous = this.queues.get(file) ?? Promise.resolve();
        const write = previous
          .catch(() => undefined)
          .then(async () => {
            // Revalidate after waiting for any other client's write.
            await resolveProjectPath(root, operation.path);
            return writeProjectFile(
              root,
              file,
              operation.path,
              operation.content,
              operation.expectedRevision,
            );
          });
        this.queues.set(file, write);
        try {
          outcome = { status: "written", file: await write };
        } finally {
          if (this.queues.get(file) === write) this.queues.delete(file);
        }
      }
      return { type: "file.result", requestId: request.requestId, outcome };
    } catch (error) {
      return {
        type: "file.result",
        requestId: request.requestId,
        outcome: {
          status: error instanceof FileConflict ? "conflict" : "error",
          message: fileError(error, searched),
        },
      };
    }
  }

  /** What changes the project's folders. Null for an operation that is not one of these. */
  private async manage(
    root: string,
    operation: FileRequest["operation"],
  ): Promise<FileResult["outcome"] | null> {
    const run = async (): Promise<FileResult["outcome"] | null> => {
      switch (operation.kind) {
        case "move":
          return { status: "moved", entry: await moveEntry(root, operation.path, operation.to) };
        case "copy":
          return { status: "created", entry: await copyEntry(root, operation.path, operation.to) };
        case "delete":
          return { status: "deleted", trashId: await this.trash.put(root, operation.path) };
        case "restore":
          return { status: "created", entry: await this.trash.restore(root, operation.trashId) };
        case "import": {
          const entry = await importFile(
            root,
            operation.path,
            await stagedUpload(this.workspace.attachmentsDirectory, operation.uploadId),
            operation.replace ?? false,
            this.trash,
          );
          return entry ? { status: "created", entry } : { status: "exists", path: operation.path };
        }
        default:
          return null;
      }
    };
    const outcome = await run();
    if (outcome) this.search.forget();
    return outcome;
  }
}

async function createProjectEntry(
  root: string,
  path: string,
  kind: "file" | "directory",
  parents = false,
): Promise<FileEntry> {
  const file = projectPath(root, path);
  if (file === root) throw new Error("Enter a name inside this project.");
  if (parents) await createFolders(root, relative(root, dirname(file)));
  // Only the final entry may be missing. Every parent must exist inside the project without links.
  await resolveProjectPath(root, relative(root, dirname(file)));
  if (kind === "directory") {
    await mkdir(file);
  } else {
    // Exclusive creation cannot replace an existing file, directory, or symbolic link.
    const handle = await open(file, "wx");
    await handle.close();
  }
  return { name: basename(file), path: relative(root, file).split(sep).join("/"), kind };
}

/** "This file is larger than 4 MB…": the limit as the person reads it. */
const editorLimit = (limit: number) =>
  `This file is larger than ${limit / (1024 * 1024)} MB, the most the editor opens.`;

async function readProjectFile(
  file: string,
  path: string,
  limit = MAX_FILE_BYTES,
): Promise<ProjectFile> {
  const handle = await open(
    file,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const before = await handle.stat();
    if (!before.isFile()) throw new Error("Only regular text files can be opened.");
    if (before.size > limit) throw new Error(editorLimit(limit));
    const buffer = Buffer.alloc(limit + 1);
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await handle.read(buffer, size, buffer.length - size, size);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > limit) throw new Error(editorLimit(limit));
    const after = await handle.stat();
    if (before.mtimeMs !== after.mtimeMs || before.size !== after.size)
      throw new Error("File changed while loading. Try again.");
    const bytes = buffer.subarray(0, size);
    let content: string;
    try {
      content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      throw new Error("This is not a UTF-8 text file. Open it in a terminal.");
    }
    if (content.includes("\0")) throw new Error("Binary files cannot be edited here.");
    return { path, content, revision: revision(bytes), size };
  } finally {
    await handle.close();
  }
}

async function writeProjectFile(
  root: string,
  file: string,
  path: string,
  content: string,
  expected: string,
): Promise<ProjectFile> {
  const bytes = Buffer.from(content, "utf8");
  if (bytes.length > MAX_FILE_BYTES) throw new Error(editorLimit(MAX_FILE_BYTES));
  if (content.includes("\0")) throw new Error("Binary files cannot be edited here.");
  const current = await readProjectFile(file, path);
  const nextRevision = revision(bytes);
  // A lost acknowledgement may be retried without replacing an agent's newer content.
  if (current.revision === nextRevision) return current;
  if (current.revision !== expected)
    throw new FileConflict(
      "The file changed on disk. Your draft is kept. Compare it with the latest version before saving.",
    );
  const stat = await lstat(file);
  const temporary = join(dirname(file), `.${basename(file)}.concors-${randomUUID()}.tmp`);
  try {
    const handle = await open(temporary, "wx", stat.mode & 0o777);
    try {
      await handle.writeFile(bytes);
      await handle.chmod(stat.mode & 0o777);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await resolveProjectPath(root, path);
    if ((await readProjectFile(file, path)).revision !== expected)
      throw new FileConflict("The file changed while saving. Your draft is kept.");
    await rename(temporary, file);
    return { path, content, size: bytes.length, revision: nextRevision };
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
}

/** A path as people write it: the home folder as `~`. */
function tildePath(path: string): string {
  const home = homedir();
  return path === home ? "~" : path.startsWith(home + sep) ? `~${path.slice(home.length)}` : path;
}

export function fileError(error: unknown, root?: string): string {
  if (error && typeof error === "object" && "code" in error) {
    if (error.code === "EEXIST")
      return "A file or folder with that name already exists. Choose another name.";
    if (error.code === "ENOENT")
      // Often the agent saved it outside the workspace (a tool's own temporary folder, say), which
      // nothing here can open; saying where it was looked for tells the reader what to ask for.
      return root
        ? `Not found in ${tildePath(root)}. It may not be written yet, or the agent saved it outside this workspace: ask it to move it here.`
        : "File or folder not found. It may have moved or not been written yet: refresh the file tree or try again.";
    if (error.code === "EACCES" || error.code === "EPERM")
      return "The machine denied access to this file.";
    if (error.code === "ENOTDIR" || error.code === "EISDIR")
      return "Choose a file or folder of the correct type.";
    return "Could not access this file on the machine. Try again.";
  }
  return error instanceof Error ? error.message : "Could not access this file.";
}
