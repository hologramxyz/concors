import { shortPath } from "@/agents/short-path";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";

/**
 * A path on a card: inside a workspace, from the workspace's own folder down
 * ("agent-sandbox-bots/REPEAT.md"), so a title never shortens a file to its bare name and repeats
 * itself ("create REPEAT.md at REPEAT.md"); anywhere else, only its last two parts, which name the
 * file and the folder it is in.
 */
export function cardPath(path: string, roots: readonly string[]): string {
  const inside = fromWorkspace(path, roots);
  if (inside) return inside;
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return parts.length > 2 ? parts.slice(-2).join("/") : path;
}

/**
 * A path inside one of the given folders, written from that folder's own name down
 * ("agent-sandbox-bots/REPEAT.md"), the deepest folder when one holds another; null for any other
 * path.
 */
export function fromWorkspace(path: string, roots: readonly string[]): string | null {
  const trimmed = path.replace(/[\\/]+$/, "");
  // The folder itself, by its name.
  if (roots.some((root) => root.replace(/[\\/]+$/, "") === trimmed))
    return trimmed.split(/[\\/]/).pop() || path;
  const relative = shortPath(path, roots, null);
  if (relative === path) return null;
  const root = path.slice(0, path.length - relative.length - 1).replace(/[\\/]+$/, "");
  const name = root.split(/[\\/]/).pop();
  return name ? `${name}/${relative}` : relative;
}

/**
 * Paths inside a bot's own folder, from inside it ("PLAIN7.md"): the folder's name is only the
 * bot's ID, so it is never shown. Null `folder` leaves the text as it is.
 */
export function insideOwn(text: string, folder: string | null): string {
  if (!folder) return text;
  return text.split(`${folder.replace(/[\\/]+$/, "")}/`).join("");
}

// An absolute or home path that starts a word, up to the next space, quote or bracket.
const PATH = /(?<=^|[\s'"`([{])~?\/[^\s'"`()[\]{}<>,;]+/g;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Every path in a line of text, shortened as `cardPath` does; a stop after one stays a stop. A
 * workspace's own folder may have spaces in it, so it is found by name first: a path inside it is
 * written from the workspace's folder down, and the folder itself by its name.
 */
export function shortenPaths(text: string, roots: readonly string[]): string {
  const folders = roots
    .map((root) => root.replace(/[\\/]+$/, ""))
    .filter((root) => root.length > 1)
    .sort((a, b) => b.length - a.length);
  for (const root of folders) {
    const name = root.split(/[\\/]/).pop() ?? root;
    text = text
      .replace(new RegExp(`${escape(root)}[\\\\/]`, "g"), `${name}/`)
      .replace(new RegExp(`${escape(root)}(?![^\\s.,:;!?'"\`)\\]])`, "g"), name);
  }
  return text.replace(PATH, (match) => {
    const end = /[.:!?]+$/.exec(match)?.[0] ?? "";
    const path = match.slice(0, match.length - end.length);
    return path.length > 1 ? cardPath(path, roots) + end : match;
  });
}

/**
 * How an item's review shows a path: inside a workspace from its folder's name down, as is a chat's
 * own folder; a bot's own folder, whose name is only its ID, from inside it.
 */
export function shortPaths(workspace: WorkspaceSnapshot | null, agent: AgentInfo | undefined) {
  const home = agent?.supervisor ? agent.directory : null;
  const roots = [
    ...(workspace?.projects ?? []).map((project) => project.directory),
    ...(agent && !home ? [agent.directory] : []),
  ];
  return (path: string) => {
    const inside = insideOwn(path, home);
    return inside === path ? (fromWorkspace(path, roots) ?? path) : inside;
  };
}
