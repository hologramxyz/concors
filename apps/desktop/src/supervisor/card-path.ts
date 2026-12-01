import { shortPath } from "@/agents/short-path";

/**
 * A path on a card: inside a workspace, from the workspace down (as Overview writes it); anywhere
 * else, only its last two parts, which name the file and the folder it is in.
 */
export function cardPath(path: string, roots: readonly string[]): string {
  const relative = shortPath(path, roots, null);
  if (relative !== path) return relative;
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return parts.length > 2 ? parts.slice(-2).join("/") : path;
}

// An absolute or home path that starts a word, up to the next space, quote or bracket.
const PATH = /(?<=^|[\s'"`([{])~?\/[^\s'"`()[\]{}<>,;]+/g;

/** Every path in a line of text, shortened as `cardPath` does; a stop after one stays a stop. */
export function shortenPaths(text: string, roots: readonly string[]): string {
  return text.replace(PATH, (match) => {
    const end = /[.:!?]+$/.exec(match)?.[0] ?? "";
    const path = match.slice(0, match.length - end.length);
    return path.length > 1 ? cardPath(path, roots) + end : match;
  });
}
