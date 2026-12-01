/**
 * In a bot's own chat, a path inside the bot's own working folder, as the agent wrote it in a
 * reply, shows from inside that folder ("PLAIN7D.md"): the folder's name is only the bot's ID. The
 * full path stays in its tooltip. Paths anywhere else are left as written.
 */

interface Node {
  type: string;
  value?: string;
  children?: Node[];
  data?: Record<string, unknown>;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The folder's paths in a run of text: its absolute or "~" form, a separator, then the rest. */
function pattern(folders: readonly string[]): RegExp | null {
  const roots = folders.map((f) => f.replace(/[\\/]+$/, "")).filter((f) => f.length > 1);
  if (!roots.length) return null;
  return new RegExp(`(?:${roots.map(escape).join("|")})[\\\\/][^\\s'"\`()<>[\\]{},;]*`, "g");
}

/** A path's text from inside the folder; a stop after it stays a stop outside it. */
function split(match: string, folders: readonly string[]) {
  const end = /[.:!?]+$/.exec(match)?.[0] ?? "";
  const path = match.slice(0, match.length - end.length);
  const root = folders.find((f) => path.startsWith(f.replace(/[\\/]+$/, "")));
  const inside = root ? path.slice(root.replace(/[\\/]+$/, "").length + 1) : "";
  return { path, end, inside };
}

/** The text with every own-folder path written from inside it, for places without a tooltip. */
export function ownPathsText(text: string, folders: readonly string[]): string {
  const find = pattern(folders);
  if (!find) return text;
  return text.replace(find, (match) => {
    const { inside, end } = split(match, folders);
    return inside ? inside + end : match;
  });
}

function rewrite(parent: Node, find: RegExp, folders: readonly string[]): void {
  if (!parent.children) return;
  const next: Node[] = [];
  for (const child of parent.children) {
    if (child.type === "text" && child.value) {
      let at = 0;
      for (const match of child.value.matchAll(find)) {
        const { path, end, inside } = split(match[0], folders);
        if (!inside) continue;
        if (match.index > at)
          next.push({ type: "text", value: child.value.slice(at, match.index) });
        next.push({
          type: "ownPath",
          data: {
            hName: "span",
            hProperties: { title: path, "data-own-path": "" },
            hChildren: [{ type: "text", value: inside }],
          },
        });
        at = match.index + match[0].length - end.length;
      }
      next.push(at ? { type: "text", value: child.value.slice(at) } : child);
      continue;
    }
    if (child.type === "inlineCode" && child.value) {
      const shown = ownPathsText(child.value, folders);
      if (shown !== child.value) {
        next.push({
          ...child,
          value: shown,
          data: { ...child.data, hProperties: { title: child.value, "data-own-path": "" } },
        });
        continue;
      }
    }
    if (!["code", "html", "definition"].includes(child.type)) rewrite(child, find, folders);
    next.push(child);
  }
  parent.children = next.filter((node) => node.type !== "text" || node.value);
}

/** A remark plugin: the bot's own folder's paths, in its absolute and "~" forms, from inside it. */
export function remarkOwnPaths(options: { folders: readonly string[] }) {
  return (tree: unknown) => {
    const find = pattern(options.folders);
    if (find) rewrite(tree as Node, find, options.folders);
  };
}
