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

export function remarkHideBrowserComplete(this: { parse(source: string): MarkdownNode }) {
  return (tree: MarkdownNode, file: { toString(): string }) => {
    const source = file.toString();
    const visible = source.replace(BROWSER_COMPLETE_LINE, (line: string, offset: number) => {
      const start = offset + line.indexOf("::");
      const paragraph = tree.children?.find(
        (node) => node.type === "paragraph" && containsOffset(node, start),
      );
      if (!paragraph) return line;
      const inline = paragraph.children?.some(
        (node) => node.type !== "text" && containsOffset(node, start),
      );
      return inline ? line : " ".repeat(line.length);
    });
    // Keep source offsets intact for components that copy the original Markdown of a block.
    if (visible !== source) tree.children = this.parse(visible).children ?? [];
  };
}
