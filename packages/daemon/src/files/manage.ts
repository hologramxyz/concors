import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  chmod,
  copyFile,
  cp,
  lstat,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, relative, sep } from "node:path";
import type { FileEntry } from "@concors/protocol";
import { projectPath, resolveProjectPath } from "./paths.ts";

/** Long enough to notice a mistake, short enough that the trash never becomes an archive. */
const KEEP_TRASH_MS = 7 * 24 * 60 * 60 * 1000;

const missing = (error: unknown) =>
  !!error && typeof error === "object" && "code" in error && error.code === "ENOENT";
const taken = () =>
  Object.assign(new Error("A file or folder with that name already exists."), { code: "EEXIST" });

/** The entry itself, which must exist, be inside the project, and not be what makes it one. */
async function managed(root: string, path: string): Promise<string> {
  const file = await resolveProjectPath(root, path);
  if (file === root) throw new Error("The project's own folder cannot be changed here.");
  guardGit(root, file);
  return file;
}

function guardGit(root: string, file: string) {
  if (relative(root, file).split(sep).includes(".git"))
    throw new Error("Git's own files cannot be changed here. Use a terminal.");
}

/** Where something is to go: free, inside the project, in a folder that exists unless created. */
async function destination(root: string, path: string, createParents: boolean): Promise<string> {
  const file = projectPath(root, path);
  if (file === root) throw new Error("Enter a name inside this project.");
  guardGit(root, file);
  const parent = relative(root, dirname(file));
  if (createParents) await createFolders(root, parent);
  else await resolveProjectPath(root, parent);
  return file;
}

/** One folder at a time, so a link on the way is refused instead of followed out of the project. */
export async function createFolders(root: string, path: string): Promise<void> {
  let cursor = "";
  for (const part of path.split(sep).filter(Boolean)) {
    cursor = join(cursor, part);
    try {
      const folder = await resolveProjectPath(root, cursor);
      if (!(await lstat(folder)).isDirectory())
        throw new Error(`“${part}” is a file, so nothing can be created inside it.`);
    } catch (error) {
      if (!missing(error)) throw error;
      await mkdir(projectPath(root, cursor)).catch((cause: NodeJS.ErrnoException) => {
        if (cause.code !== "EEXIST") throw cause;
      });
    }
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (missing(error)) return false;
    throw error;
  }
}

/** A rename that also works between disks, where the trash or an upload may be. */
async function relocate(from: string, to: string): Promise<void> {
  try {
    await rename(from, to);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EXDEV")) throw error;
    await cp(from, to, {
      recursive: true,
      errorOnExist: true,
      force: false,
      preserveTimestamps: true,
      verbatimSymlinks: true,
    });
    await rm(from, { recursive: true, force: true });
  }
}

async function entryAt(root: string, file: string): Promise<FileEntry> {
  return {
    name: basename(file),
    path: relative(root, file).split(sep).join("/"),
    kind: (await lstat(file)).isDirectory() ? "directory" : "file",
  };
}

const inside = (folder: string, file: string) => file.startsWith(folder + sep);

/**
 * Renames or moves. Nothing is ever replaced: rename(2) would silently overwrite a file, so the
 * place is checked first. (Another process taking the name in between is the one gap left.)
 */
export async function moveEntry(root: string, path: string, to: string): Promise<FileEntry> {
  const from = await managed(root, path);
  const target = await destination(root, to, false);
  if (inside(from, target)) throw new Error("A folder cannot be moved into itself.");
  if (from === target) return entryAt(root, from);
  if (await exists(target)) {
    // Changing only the case of a name finds the same file where case does not matter (macOS).
    const [a, b] = await Promise.all([lstat(from), lstat(target)]);
    const recased =
      from.toLowerCase() === target.toLowerCase() && a.ino === b.ino && a.dev === b.dev;
    if (!recased) throw taken();
  }
  await relocate(from, target);
  return entryAt(root, target);
}

export async function copyEntry(root: string, path: string, to: string): Promise<FileEntry> {
  const from = await managed(root, path);
  const target = await destination(root, to, false);
  if (inside(from, target)) throw new Error("A folder cannot be copied into itself.");
  if (await exists(target)) throw taken();
  if ((await lstat(from)).isDirectory())
    await cp(from, target, {
      recursive: true,
      errorOnExist: true,
      force: false,
      verbatimSymlinks: true,
    });
  else await copyFile(from, target, constants.COPYFILE_EXCL);
  return entryAt(root, target);
}

/**
 * Deleted files wait in the daemon's own data folder, not the project, where git and every search
 * would see them. Each has a folder of its own with a note of where it came from.
 */
export class FileTrash {
  readonly #directory: string;
  constructor(directory: string) {
    this.#directory = directory;
  }

  async put(root: string, path: string): Promise<string> {
    const file = await managed(root, path);
    const trashId = randomUUID();
    const place = join(this.#directory, trashId);
    await mkdir(place, { recursive: true, mode: 0o700 });
    await writeFile(
      join(place, "origin.json"),
      JSON.stringify({ root, path: relative(root, file), deletedAt: Date.now() }),
    );
    try {
      await relocate(file, join(place, "entry"));
    } catch (error) {
      await rm(place, { recursive: true, force: true });
      throw error;
    }
    void this.sweep();
    return trashId;
  }

  async restore(root: string, trashId: string): Promise<FileEntry> {
    const place = join(this.#directory, trashId);
    const origin = await this.#origin(trashId);
    if (!origin || origin.root !== root)
      throw new Error("This is no longer in the trash, so it cannot be put back.");
    const target = await destination(root, origin.path, true);
    if (await exists(target)) throw taken();
    await relocate(join(place, "entry"), target);
    await rm(place, { recursive: true, force: true });
    return entryAt(root, target);
  }

  async sweep(now = Date.now()): Promise<void> {
    for (const trashId of await readdir(this.#directory).catch(() => [])) {
      const origin = await this.#origin(trashId);
      if (origin && now - origin.deletedAt > KEEP_TRASH_MS)
        await rm(join(this.#directory, trashId), { recursive: true, force: true }).catch(
          () => undefined,
        );
    }
  }

  async #origin(
    trashId: string,
  ): Promise<{ root: string; path: string; deletedAt: number } | null> {
    try {
      const value: unknown = JSON.parse(
        await readFile(join(this.#directory, trashId, "origin.json"), "utf8"),
      );
      return value &&
        typeof value === "object" &&
        "root" in value &&
        typeof value.root === "string" &&
        "path" in value &&
        typeof value.path === "string" &&
        "deletedAt" in value &&
        typeof value.deletedAt === "number"
        ? { root: value.root, path: value.path, deletedAt: value.deletedAt }
        : null;
    } catch {
      return null;
    }
  }
}

/** Puts an uploaded file into the project. Null when the name is taken and may not be replaced. */
export async function importFile(
  root: string,
  path: string,
  source: string,
  replace: boolean,
  trash: FileTrash,
): Promise<FileEntry | null> {
  const target = await destination(root, path, true);
  let backup: string | undefined;
  if (await exists(target)) {
    if (!(await lstat(target)).isFile()) throw taken();
    if (!replace) return null;
    backup = await trash.put(root, relative(root, target));
  }
  // Uploads are private to the daemon's user; a project file gets the usual permissions.
  try {
    await copyFile(source, target, constants.COPYFILE_EXCL);
  } catch (error) {
    // A staged upload can disappear or the disk can fill between validation and copy.
    // Restore refuses to overwrite a file another process put here in the meantime.
    if (backup && !(await exists(target))) await trash.restore(root, backup);
    throw error;
  }
  await chmod(target, 0o666 & ~process.umask());
  return entryAt(root, target);
}
