const BROWSER_COMPLETE_LINE =
  /^ {0,3}::browser-complete\{(?:[^"'{}\r\n]|"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*')*\}[ \t]*$/gm;

interface MarkdownNode {
  type: string;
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
  return (tree: MarkdownNode, file: { toString(): string }) => {
    const source = file.toString();
    const visible = source.replace(BROWSER_COMPLETE_LINE, (line: string, offset: number) => {
      const start = offset + line.indexOf("::");
      const block = textBlockAt(tree, start);
      if (!block) return line;
      const inline = block.children?.some(
        (node) => node.type !== "text" && containsOffset(node, start),
      );
      return inline ? line : " ".repeat(line.length);
    });
    // Keep source offsets intact for components that copy the original Markdown of a block.
    if (visible !== source) tree.children = this.parse(visible).children ?? [];
  };
}
