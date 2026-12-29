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
    tree.children = this.parse(visible).children ?? [];
    file.value = visible; // Keep offsets aligned for the next remark transform.
  };
}
