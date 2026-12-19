import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { readSpreadsheet, sheetPreview } from "./spreadsheet";

export default function SpreadsheetView({
  data,
  path,
}: {
  data: Uint8Array | string;
  path: string;
}) {
  const book = useMemo(() => {
    try {
      return readSpreadsheet(data, path);
    } catch {
      return null;
    }
  }, [data, path]);
  const [selected, setSelected] = useState<string>();
  const name = selected && book?.sheetNames.includes(selected) ? selected : book?.sheetNames[0];
  const { preview, error } = useMemo(() => {
    try {
      return { preview: book && name ? sheetPreview(book.readSheet(name)) : null };
    } catch {
      return { error: true };
    }
  }, [book, name]);

  if (!book)
    return (
      <p role="alert" className="p-ds-4 text-ui text-fg-secondary">
        This spreadsheet couldn’t be opened. It may be damaged, encrypted, or use an unsupported
        format.
      </p>
    );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {book.sheetNames.length > 1 && (
        <div
          role="group"
          aria-label="Worksheets"
          className="flex shrink-0 gap-ds-1 overflow-x-auto px-ds-3 py-ds-1"
        >
          {book.sheetNames.map((sheetName) => (
            <Button
              key={sheetName}
              size="md"
              variant={name === sheetName ? "outline" : "ghost"}
              aria-pressed={name === sheetName}
              className="shrink-0"
              onClick={() => setSelected(sheetName)}
            >
              {sheetName}
            </Button>
          ))}
        </div>
      )}
      {preview ? (
        <>
          <div
            key={name}
            tabIndex={0}
            aria-label={`Worksheet ${name}`}
            className="selectable min-h-0 flex-1 overflow-auto"
          >
            <table aria-label={name} className="border-separate border-spacing-0 text-left text-ui">
              <thead className="sticky top-0 z-20 bg-surface-sunken text-fg-secondary">
                <tr>
                  <td className="sticky left-0 border-r border-b border-border-default bg-surface-sunken" />
                  {preview.columns.map((letter) => (
                    <th
                      key={letter}
                      scope="col"
                      className="min-w-24 border-r border-b border-border-default px-ds-3 py-ds-1 font-medium"
                    >
                      {letter}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((row, index) => {
                  const rowNumber = preview.firstRow + index;
                  return (
                    <tr key={rowNumber}>
                      <th
                        scope="row"
                        className="sticky left-0 border-r border-b border-border-default bg-surface-sunken px-ds-3 py-ds-1 text-right font-normal text-fg-secondary"
                      >
                        {rowNumber}
                      </th>
                      {preview.columns.map((letter, column) => (
                        <td
                          key={letter}
                          title={row[column]}
                          className="max-w-80 truncate border-r border-b border-border-default px-ds-3 py-ds-1"
                        >
                          {row[column]}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {(preview.truncated || book.limitNotice) && (
            <p role="status" className="shrink-0 border-t px-3 py-1 text-xs text-fg-secondary">
              {preview.truncated
                ? `Showing the first ${preview.rows.length} rows and ${preview.columns.length} columns.`
                : book.limitNotice}
            </p>
          )}
        </>
      ) : error ? (
        <p role="alert" className="p-ds-4 text-ui text-fg-secondary">
          This worksheet couldn’t be opened.
        </p>
      ) : (
        <p role="status" className="p-ds-4 text-ui text-fg-secondary">
          This worksheet is empty.
        </p>
      )}
    </div>
  );
}
