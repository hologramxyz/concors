/**
 * Agents name files in plain text ("Saved to docs/plan.md") far more often than as Markdown
 * links. This finds such mentions in a reply and turns them into links, so they open like any
 * file link the chat shows; whether one is openable (inside the project) is still the link's call.
 *
 * It is deliberately narrow, since a word wrongly linked is worse than a path left plain: a path
 * with a slash must end in an extension, and a bare name only counts with a known file extension.
 * Directories, URLs, home-relative paths (~/...) and text already inside a link or code block are
 * left alone.
 */

import { findFileMentions, isFileMention } from "@concors/protocol";

export { findFileMentions, isFileMention, type FileMention } from "@concors/protocol";

interface Node {
  type: string;
  value?: string;
  url?: string;
  children?: Node[];
  data?: { hProperties?: Record<string, unknown> };
}

function link(href: string, children: Node[]): Node {
  return { type: "link", url: href, children, data: { hProperties: { "data-file-mention": "" } } };
}

function linkify(parent: Node): void {
  if (!parent.children) return;
  const next: Node[] = [];
  for (const child of parent.children) {
    if (child.type === "text" && child.value) {
      let at = 0;
      for (const mention of findFileMentions(child.value)) {
        if (mention.start > at)
          next.push({ type: "text", value: child.value.slice(at, mention.start) });
        next.push(link(mention.href, [{ type: "text", value: mention.href }]));
        at = mention.end;
      }
      next.push(at ? { type: "text", value: child.value.slice(at) } : child);
      continue;
    }
    if (child.type === "inlineCode" && child.value && isFileMention(child.value)) {
      next.push(link(child.value.trim(), [child]));
      continue;
    }
    // Links already go somewhere, and code blocks are code.
    if (!["link", "linkReference", "definition", "code", "html"].includes(child.type))
      linkify(child);
    next.push(child);
  }
  parent.children = next.filter((node) => node.type !== "text" || node.value);
}

/** A remark plugin: file mentions in the reply become links marked `data-file-mention`. */
export function remarkFileMentions() {
  return (tree: unknown) => linkify(tree as Node);
}
