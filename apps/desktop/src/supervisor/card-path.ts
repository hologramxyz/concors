/*
 * Paths as the Needs you card shows them. A path inside one of the machine's workspaces reads from
 * the workspace's own folder down ("agent-sandbox/CHECKLIST.md"), which says where it is without
 * the folders above it; the full path stays in the tooltip. Any other path is left whole: nothing
 * here says which of its parts matter.
 */

const trim = (root: string) => root.replace(/[\\/]+$/, "");
const folderName = (root: string) => root.split(/[\\/]/).pop() ?? root;

/** The deepest workspace folder that holds the path, when one does. */
function workspaceOf(path: string, roots: readonly string[]): string | null {
  let best: string | null = null;
  for (const raw of roots) {
    const root = trim(raw);
    if (root.length < 2 || (best && root.length <= best.length)) continue;
    const separator = path[root.length];
    if (path === root || (path.startsWith(root) && (separator === "/" || separator === "\\")))
      best = root;
  }
  return best;
}

/** One path on the card: from its workspace's folder down, else as it is. */
export function cardPath(path: string, roots: readonly string[]): string {
  const root = workspaceOf(trim(path), roots);
  if (!root) return path;
  const rest = trim(path).slice(root.length + 1);
  return rest ? `${folderName(root)}/${rest}` : folderName(root);
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Every workspace path in a line of text, shortened as `cardPath` does. A workspace's folder may
 * have spaces in it, so each is found by its whole path, the longest first, rather than by
 * splitting words.
 */
export function shortenPaths(text: string, roots: readonly string[]): string {
  const folders = roots
    .map(trim)
    .filter((root) => root.length > 1)
    .sort((a, b) => b.length - a.length);
  for (const root of folders) {
    const name = folderName(root);
    text = text
      .replace(new RegExp(`${escape(root)}[\\\\/]`, "g"), `${name}/`)
      .replace(new RegExp(`${escape(root)}(?![^\\s.,:;!?'"\`)\\]])`, "g"), name);
  }
  return text;
}
