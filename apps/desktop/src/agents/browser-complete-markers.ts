import { QUOTE_COPY_SOURCE, quotedSource } from "./markdown-quote";

// List continuations and nested quotes can be indented as far as code. The parsed
// block tells us whether the marker is prose.
const BROWSER_COMPLETE_LINE =
  /^([ \t>]*)::browser-complete\{(?:[^"'{}\r\n]|"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*')*\}[ \t]*(\r\n|\r|\n|$)/gm;

interface MarkdownNode {
  type: string;
  value?: string | undefined;
  children?: MarkdownNode[] | undefined;
  position?:
    { start: { offset?: number | undefined }; end: { offset?: number | undefined } } | undefined;
  data?: { hProperties?: Record<string, unknown> } | undefined;
}

function containsOffset(node: MarkdownNode, offset: number): boolean {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  return start !== undefined && end !== undefined && start <= offset && offset < end;
}

function textBlockAt(node: MarkdownNode, offset: number): MarkdownNode | undefined {
  if (!containsOffset(node, offset)) return;
  if (node.type === "paragraph" || node.type === "heading") return node;
  for (const child of node.children ?? []) {
    const block = textBlockAt(child, offset);
    if (block) return block;
  }
}

function setQuoteCopySource(node: MarkdownNode, source: string): void {
  if (node.type === "blockquote") {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start !== undefined && end !== undefined) {
      const properties = ((node.data ??= {}).hProperties ??= {});
      properties[QUOTE_COPY_SOURCE] = quotedSource(source, start, end);
    }
  }
  for (const child of node.children ?? []) setQuoteCopySource(child, source);
}

export function remarkHideBrowserComplete(this: { parse(source: string): MarkdownNode }) {
  return (tree: MarkdownNode, file: { value: string | Uint8Array; toString(): string }) => {
    const source = file.toString();
    const visible = source.replace(
      BROWSER_COMPLETE_LINE,
      (line: string, prefix: string, newline: string, offset: number) => {
        const start = offset + prefix.length;
        const block = textBlockAt(tree, start);
        if (!block) return line;
        const inline = block.children?.some(
          (node) => node.type !== "text" && containsOffset(node, start),
        );
        if (inline) return line;
        // Keep the blank before a setext underline inside its original quote.
        return block.type === "heading" ? prefix + newline : "";
      },
    );
    if (visible === source) return;
    const parsed = this.parse(visible);
    setQuoteCopySource(parsed, visible);
    tree.children = parsed.children ?? [];
    file.value = visible; // Keep offsets aligned for the next remark transform.
  };
}

/** A streaming link can become a GFM autolink to a partial destination before its closing
 * parenthesis arrives. Keep only the label as plain text, and leave code and saved replies alone. */
export function remarkHideIncompleteLink() {
  return (tree: MarkdownNode, file: { toString(): string }) => {
    const source = file.toString();
    const tail = /(?:^|[\s(])(!?\[([^[\]\r\n]*)(?:\](?:\([^\s)]*)?)?)$/.exec(source);
    if (!tail?.[1]) return;
    const start = source.length - tail[1].length;
    const block = textBlockAt(tree, start);
    if (!block?.children) return;
    const index = block.children.findIndex((node) => containsOffset(node, start));
    const node = block.children[index];
    if (node?.type !== "text" || !node.value) return;
    const offset = node.value.lastIndexOf(tail[1].startsWith("!") ? "![" : "[");
    if (offset < 0) return;
    node.value = node.value.slice(0, offset) + tail[2];
    block.children.length = index + 1;
  };
}
