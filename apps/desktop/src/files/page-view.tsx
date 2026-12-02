import { useMemo, useState, type KeyboardEvent, type MouseEvent } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { AgentMarkdown } from "@/agents/markdown";
import { editCsv, parseCsv, sortedRows, type SortDirection } from "./csv";

/*
 * Markdown and CSV files as pages (docs/pages.md). The page is the file: what shows is the file's
 * text, and every edit is written back to it. Editing a Markdown page opens its text in the
 * editor (the same one as any file); a table edits one cell at a time, in place.
 */

/** A Markdown file, rendered. Clicking it (not a link in it) starts editing, when allowed. */
export function MarkdownPage({
  path,
  content,
  onEdit,
}: {
  path: string;
  content: string;
  /** Absent when this person may not edit it now. */
  onEdit?: (() => void) | undefined;
}) {
  const start = (event: MouseEvent) => {
    // Links, buttons and selected text keep their own meaning.
    if ((event.target as HTMLElement).closest("a, button, input, summary")) return;
    if (window.getSelection()?.toString()) return;
    onEdit?.();
  };
  return (
    <div
      data-file-preview
      data-page="markdown"
      className={`h-full overflow-auto p-5 ${onEdit ? "cursor-text" : ""}`}
      onClick={onEdit ? start : undefined}
    >
      <div className="mx-auto max-w-chat">
        {content.trim() ? (
          <AgentMarkdown sourcePath={path}>{content}</AgentMarkdown>
        ) : (
          <p className="text-muted-foreground">
            {onEdit ? "This page is empty. Click to write it." : "This page is empty."}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * A CSV file as a table: columns sort the view (the file keeps its order), and a cell edits in
 * place. `onChange` gets the whole file's text with the one cell changed, every other line kept
 * exactly as it was written.
 */
export function CsvTablePage({
  path,
  content,
  onChange,
  onEditing,
}: {
  path: string;
  content: string;
  /** Absent when this person may not edit it now. */
  onChange?: ((content: string) => void) | undefined;
  /** A cell is open for editing, or no longer. */
  onEditing?: (editing: boolean) => void;
}) {
  const table = useMemo(() => parseCsv(content), [content]);
  const [sort, setSort] = useState<{ column: number; direction: SortDirection } | null>(null);
  const [editing, setEditingState] = useState<{
    row: number;
    column: number;
    value: string;
  } | null>(null);
  const setEditing = (next: typeof editing) => {
    setEditingState(next);
    onEditing?.(!!next);
  };
  const header = table.rows[0] ?? [];
  const columns = Math.max(1, ...table.rows.map((row) => row.length));
  const order = sortedRows(table.rows, sort);
  const commit = () => {
    if (!editing) return;
    const current = table.rows[editing.row]?.[editing.column] ?? "";
    if (editing.value !== current)
      onChange?.(editCsv(content, editing.row, editing.column, editing.value));
    setEditing(null);
  };
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setEditing(null);
    }
  };
  const cell = (row: number, column: number) => {
    const value = table.rows[row]?.[column] ?? "";
    const name = header[column]?.trim() || `Column ${column + 1}`;
    if (editing && editing.row === row && editing.column === column)
      return (
        <input
          aria-label={`${name}, row ${row}`}
          autoFocus
          value={editing.value}
          onChange={(event) => setEditing({ ...editing, value: event.target.value })}
          onBlur={commit}
          onKeyDown={keys}
          className="w-full min-w-24 rounded bg-background px-1.5 py-0.5 ring-1 ring-ring outline-none"
        />
      );
    if (!onChange) return <span className="whitespace-pre-wrap">{value}</span>;
    return (
      <button
        type="button"
        aria-label={`Edit ${name}, row ${row}: ${value || "empty"}`}
        onClick={() => setEditing({ row, column, value })}
        className="block min-h-5 w-full cursor-text text-left whitespace-pre-wrap"
      >
        {value}
      </button>
    );
  };
  if (!table.rows.length)
    return (
      <p data-page="table" className="p-5 text-muted-foreground">
        This table is empty.
      </p>
    );
  return (
    <div data-file-preview data-page="table" className="selectable h-full overflow-auto p-5">
      <table aria-label={path.split("/").pop()} className="border-collapse text-sm">
        <thead>
          <tr>
            {Array.from({ length: columns }, (_, column) => {
              const active = sort?.column === column ? sort.direction : null;
              const name = header[column] ?? "";
              return (
                <th
                  key={column}
                  scope="col"
                  aria-sort={active ?? "none"}
                  className="border bg-muted/50 p-0 text-left font-medium"
                >
                  <span className="flex items-center">
                    <span className="min-w-0 flex-1 px-2.5 py-1.5">{cell(0, column)}</span>
                    <button
                      type="button"
                      aria-label={`Sort by ${name.trim() || `column ${column + 1}`}`}
                      onClick={() =>
                        setSort(
                          active === "ascending"
                            ? { column, direction: "descending" }
                            : active === "descending"
                              ? null
                              : { column, direction: "ascending" },
                        )
                      }
                      className={`mr-1 flex shrink-0 rounded p-1 hover:bg-muted ${active ? "text-foreground" : "text-muted-foreground"}`}
                    >
                      {active === "descending" ? (
                        <ArrowDown className="size-3.5" aria-hidden />
                      ) : active === "ascending" ? (
                        <ArrowUp className="size-3.5" aria-hidden />
                      ) : (
                        <ArrowUpDown className="size-3.5" aria-hidden />
                      )}
                    </button>
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {order.map((row) => (
            <tr key={row}>
              {Array.from({ length: columns }, (_, column) => (
                <td key={column} className="border px-2.5 py-1.5 align-top">
                  {cell(row, column)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
