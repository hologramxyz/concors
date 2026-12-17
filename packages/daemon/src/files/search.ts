import { opendir } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { MAX_FOUND_FILES, type FoundFile } from "@concors/protocol";
import { LAST, SKIPPED } from "./locate.ts";

const MAX_ENTRIES = 200_000;
const MAX_MS = 4000;
/** Long enough to type a name against one walk of the project, short enough to notice new files. */
const KEEP_MS = 10_000;
const MAX_INDEXES = 4;

interface Index {
  paths: string[];
  partial: boolean;
}

/**
 * Finds files by name or path anywhere below a folder. The first letter walks the folder once and
 * the next ones reuse that list, so typing stays quick without an index kept on disk or a watcher.
 */
export class FileSearch {
  readonly #indexes = new Map<string, { index: Promise<Index>; expires: number }>();

  async find(root: string, folder: string, query: string, hidden: boolean) {
    const index = await this.#index(folder);
    const prefix = relative(root, folder).split(sep).join("/");
    const found = rankFiles(index.paths, query, hidden);
    return {
      ...found,
      files: found.files.map((file) =>
        prefix
          ? {
              path: `${prefix}/${file.path}`,
              positions: file.positions.map((position) => position + prefix.length + 1),
            }
          : file,
      ),
      partial: index.partial,
    };
  }

  /** Something was created, moved or deleted through the app: look again. */
  forget(): void {
    this.#indexes.clear();
  }

  #index(folder: string): Promise<Index> {
    const kept = this.#indexes.get(folder);
    if (kept && kept.expires > Date.now()) return kept.index;
    // From when the walk ends, or a slow one would be thrown away before its second use.
    const entry = { index: walk(folder), expires: Infinity };
    this.#indexes.delete(folder);
    this.#indexes.set(folder, entry);
    void entry.index.then(
      () => (entry.expires = Date.now() + KEEP_MS),
      () => this.#indexes.delete(folder),
    );
    while (this.#indexes.size > MAX_INDEXES) {
      const oldest = this.#indexes.keys().next().value;
      if (oldest === undefined) break;
      this.#indexes.delete(oldest);
    }
    return entry.index;
  }
}

/** Breadth first, build output last, so the limits cut off what is least likely to be wanted. */
async function walk(root: string, limits: { entries?: number; ms?: number } = {}): Promise<Index> {
  const deadline = Date.now() + (limits.ms ?? MAX_MS);
  let budget = limits.entries ?? MAX_ENTRIES;
  const paths: string[] = [];
  const last: string[] = [];
  const visit = async (start: readonly string[], deferring: boolean) => {
    const folders = [...start];
    for (const folder of folders) {
      let entries;
      try {
        entries = await opendir(folder);
      } catch (error) {
        if (folder === root) throw error;
        continue; // One unreadable folder should not end the search.
      }
      for await (const entry of entries) {
        if (--budget < 0 || Date.now() > deadline) return false;
        const full = join(folder, entry.name);
        if (entry.isDirectory()) {
          if (SKIPPED.has(entry.name)) continue;
          if (deferring && LAST.has(entry.name)) last.push(full);
          else folders.push(full);
        } else if (entry.isFile()) paths.push(relative(root, full).split(sep).join("/"));
      }
    }
    return true;
  };
  const complete = (await visit([root], true)) && (await visit(last, false));
  return { paths, partial: !complete };
}

const isHidden = (path: string) => path.startsWith(".") || path.includes("/.");

export function rankFiles(
  paths: readonly string[],
  query: string,
  showHidden: boolean,
  limit = MAX_FOUND_FILES,
): { files: FoundFile[]; total: number; hidden: number } {
  const wanted = query.trim().replaceAll("\\", "/").toLowerCase();
  if (!wanted) return { files: [], total: 0, hidden: 0 };
  let hidden = 0;
  const found: { path: string; positions: number[]; score: number }[] = [];
  for (const path of paths) {
    const match = matchPath(path, wanted);
    if (!match) continue;
    if (!showHidden && isHidden(path)) hidden++;
    else found.push({ path, ...match });
  }
  found.sort(
    (a, b) => b.score - a.score || a.path.length - b.path.length || a.path.localeCompare(b.path),
  );
  return {
    files: found.slice(0, limit).map(({ path, positions }) => ({ path, positions })),
    total: found.length,
    hidden,
  };
}

/**
 * Whether the letters of `wanted` (lower case) appear in order, and how well. Written together in
 * the name beats together in the path, which beats scattered; the start of the name or of a word
 * beats the middle of one. Spaces between words are optional in the path.
 */
export function matchPath(
  path: string,
  wanted: string,
): { positions: number[]; score: number } | null {
  const text = path.toLowerCase();
  // Lower-casing a few characters changes their length, which would misplace every position.
  if (text.length !== path.length) return null;
  const nameStart = text.lastIndexOf("/") + 1;
  const run = (start: number) => Array.from(wanted, (_, index) => start + index);
  const inName = text.indexOf(wanted, nameStart);
  if (inName >= 0) {
    const whole = text.length - nameStart === wanted.length;
    const score = whole ? 1000 : inName === nameStart ? 900 : startsWord(path, inName) ? 800 : 700;
    return { positions: run(inName), score };
  }
  const inPath = text.lastIndexOf(wanted);
  if (inPath >= 0) return { positions: run(inPath), score: startsWord(path, inPath) ? 600 : 500 };
  const letters = wanted.replaceAll(" ", "");
  // From the name first: "osum" means order-summary, not a letter from each of four folders.
  const scattered =
    (letters.includes("/") ? null : inOrder(path, text, letters, nameStart)) ??
    inOrder(path, text, letters, 0);
  if (!scattered) return null;
  const first = scattered[0] ?? 0;
  const last = scattered.at(-1) ?? 0;
  const gaps = last - first + 1 - scattered.length;
  const words = scattered.filter((position) => startsWord(path, position)).length;
  return {
    positions: scattered,
    score: (first >= nameStart ? 300 : 100) + words * 10 - Math.min(gaps, 90),
  };
}

const startsWord = (path: string, index: number) => {
  if (index === 0) return true;
  const before = path[index - 1] ?? "";
  const here = path[index] ?? "";
  return /[^A-Za-z0-9]/.test(before) || (/[a-z0-9]/.test(before) && /[A-Z]/.test(here));
};

/** The letters in order, taking the start of a word over an earlier letter inside one. */
function inOrder(path: string, text: string, letters: string, from: number): number[] | null {
  const positions: number[] = [];
  let cursor = from;
  for (let index = 0; index < letters.length; index++) {
    const letter = letters[index] ?? "";
    const next = text.indexOf(letter, cursor);
    if (next < 0) return null;
    let chosen = next;
    if (next !== cursor || index === 0)
      for (let at = next; at >= 0; at = text.indexOf(letter, at + 1))
        if (startsWord(path, at) && hasInOrder(text, letters.slice(index + 1), at + 1)) {
          chosen = at;
          break;
        }
    positions.push(chosen);
    cursor = chosen + 1;
  }
  return positions;
}

function hasInOrder(text: string, letters: string, from: number): boolean {
  let cursor = from;
  for (const letter of letters) {
    const next = text.indexOf(letter, cursor);
    if (next < 0) return false;
    cursor = next + 1;
  }
  return true;
}
