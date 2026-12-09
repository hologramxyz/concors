// How the Open folder dialog writes a folder's path: under home as ~, and shortened in the middle.

/** `directory` under `home` as `~/…`; elsewhere, or with no home known yet, as it is. */
export function homeRelative(directory: string, home: string | null): string {
  const base = home?.replace(/[\\/]+$/, "");
  // No home known yet, or a home at the root, which every path is under: write it out in full.
  if (!base) return directory;
  if (directory === base) return "~";
  for (const separator of ["/", "\\"])
    if (directory.startsWith(base + separator)) return `~${directory.slice(base.length)}`;
  return directory;
}

/**
 * `path` with `drop` folders after its first taken out of the middle: `~/a/…/d/e`. The first and
 * the last are always kept whole, so the folder it names is never cut.
 */
export function shortenPath(path: string, drop: number): string {
  const parts = pathParts(path);
  const separator = path.includes("/") ? "/" : "\\";
  if (drop <= 0 || parts.length < 3) return path;
  const kept = Math.min(drop, parts.length - 2);
  return [parts[0], "…", ...parts.slice(1 + kept)].join(separator);
}

/** The folders of `path`, split on the separator it uses, without a trailing empty one. */
export function pathParts(path: string): string[] {
  const parts = path.split(path.includes("/") ? "/" : "\\");
  return parts.length > 1 && parts.at(-1) === "" ? parts.slice(0, -1) : parts;
}

/** Folders in a home that the places list offers, when home has them, in this order. */
export const STANDARD_PLACES = ["Desktop", "Documents", "Downloads"] as const;

/** `name` inside `directory`, with the separator `directory` uses. */
export function joinPath(directory: string, name: string): string {
  const separator = directory.includes("\\") && !directory.includes("/") ? "\\" : "/";
  return directory.endsWith(separator) ? directory + name : `${directory}${separator}${name}`;
}

/** The folder that holds `directory`, or null for a root. */
export function parentPath(directory: string): string | null {
  const parts = pathParts(directory);
  if (parts.length < 2) return null;
  const separator = directory.includes("/") ? "/" : "\\";
  const parent = parts.slice(0, -1).join(separator);
  return parent === "" ? separator : /^[A-Za-z]:$/.test(parent) ? parent + separator : parent;
}

/**
 * Each folder of `directory` to go back to, from home (named as the home folder is) when it is
 * under home, else from the root.
 */
export function breadcrumb(
  directory: string,
  home: string | null,
): { label: string; directory: string }[] {
  const crumbs: { label: string; directory: string }[] = [];
  for (let at: string | null = directory; at; at = parentPath(at)) {
    crumbs.unshift({ label: pathParts(at).at(-1) || at, directory: at });
    if (home && at === home.replace(/[\\/]+$/, "")) break;
  }
  return crumbs;
}

/**
 * Up to four folders that held this machine's workspaces, newest first: closed ones by when they
 * closed, then open ones, latest added first. Home and the root are places of their own already.
 */
export function recentFolders(
  workspace: {
    projects: readonly { directory: string }[];
    closedProjects?: readonly { directory: string }[] | undefined;
  } | null,
  home: string | null,
): string[] {
  if (!workspace) return [];
  const base = home?.replace(/[\\/]+$/, "");
  const folders: string[] = [];
  for (const project of [
    ...(workspace.closedProjects ?? []),
    ...[...workspace.projects].reverse(),
  ]) {
    const parent = parentPath(project.directory);
    if (!parent || parent === base || !parentPath(parent) || folders.includes(parent)) continue;
    folders.push(parent);
    if (folders.length === 4) break;
  }
  return folders;
}

/** The folder a typed `path` asks for, when that is plain without asking the machine. */
export function requestedPath(path: string, home: string | null): string | null {
  const value = path.trim().replace(/(.)[\\/]+$/, "$1");
  if (home && (value === "~" || value.startsWith("~/") || value.startsWith("~\\")))
    return value === "~" ? home : joinPath(home, value.slice(2));
  return value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value) ? value : null;
}
