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
