export type DiffLineKind = "added" | "removed" | null;

/**
 * Which lines of a diff were added and which removed. The `---` and `+++` pair naming the file is
 * neither; a removed line that itself starts with `--` is not followed by a `+++` one.
 */
export function diffLineKinds(lines: readonly string[]): DiffLineKind[] {
  const names = new Set<number>();
  lines.forEach((line, index) => {
    if (line.startsWith("--- ") && lines[index + 1]?.startsWith("+++ "))
      names.add(index).add(index + 1);
  });
  return lines.map((line, index) =>
    names.has(index)
      ? null
      : line.startsWith("+")
        ? "added"
        : line.startsWith("-")
          ? "removed"
          : null,
  );
}
