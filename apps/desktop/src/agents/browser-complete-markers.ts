import { QUOTE_COPY_SOURCE, quotedSource } from "./markdown-quote";

const BROWSER_COMPLETE_LINE =
  /^ {0,3}::browser-complete\{(?:[^"'{}\r\n]|"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*')*\}[ \t]*(\r\n|\r|\n|$)/gm;

interface MarkdownNode {
  type: string;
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
  return (tree: MarkdownNode, file: { toString(): string }) => {
    const source = file.toString();
    const visible = source.replace(
      BROWSER_COMPLETE_LINE,
      (line: string, newline: string, offset: number) => {
        const start = offset + line.indexOf("::");
        const block = textBlockAt(tree, start);
        if (!block) return line;
        const inline = block.children?.some(
          (node) => node.type !== "text" && containsOffset(node, start),
        );
        if (inline) return line;
        // Leave a blank before a setext underline so it cannot attach to earlier prose.
        return block.type === "heading" ? newline : "";
      },
    );
    if (visible === source) return;
    const parsed = this.parse(visible);
    setQuoteCopySource(parsed, visible);
    tree.children = parsed.children ?? [];
  };
}
