import type { ReactNode } from "react";
import type { FoundFile } from "@concors/protocol";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { FileTypeIcon } from "./file-type-icon";
import { baseName, parentOf } from "./paths";
import type { FindList } from "./use-find-list";
import type { useFileSearch } from "./use-file-search";
import { LoadingRows } from "./tree-directory";

export function FoundFiles({
  list,
  label,
  files,
  activePath,
  children,
}: {
  list: FindList;
  label: string;
  files: readonly FoundFile[];
  activePath: string | null;
  children?: ReactNode;
}) {
  return (
    <>
      {files.length > 0 && (
        <div id={list.id} role="listbox" aria-label={label}>
          {files.map(({ path, positions }, index) => {
            const nameStart = path.length - baseName(path).length;
            return (
              <div
                key={path}
                id={`${list.id}-${index}`}
                role="option"
                aria-label={path}
                aria-selected={index === list.index}
                // The cursor stays in the field, ready for another name.
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => index !== list.index && list.highlight(index)}
                onClick={() => list.onOpen(path)}
                className={cn(
                  "mx-ds-1 flex min-h-[30px] cursor-pointer items-center gap-ds-2 rounded-ds-sm px-ds-2 text-ui",
                  path === activePath && "text-fg-primary",
                  index === list.index && "bg-fill-active text-fg-primary",
                )}
              >
                <FileTypeIcon path={baseName(path)} />
                <span className="max-w-full shrink-0 truncate">
                  <Matched text={baseName(path)} from={nameStart} positions={positions} />
                </span>
                <span className="min-w-0 truncate text-xs text-fg-secondary">
                  <Matched text={parentOf(path)} from={0} positions={positions} />
                </span>
              </div>
            );
          })}
        </div>
      )}
      {children}
    </>
  );
}

/** The letters that were typed stand out from the rest of the name. */
function Matched({
  text,
  from,
  positions,
}: {
  text: string;
  from: number;
  positions: readonly number[];
}) {
  const matched = new Set(positions);
  const parts: { text: string; match: boolean }[] = [];
  for (let index = 0; index < text.length; index++) {
    const match = matched.has(from + index);
    const last = parts.at(-1);
    if (last?.match === match) last.text += text[index];
    else parts.push({ text: text[index] ?? "", match });
  }
  return parts.map((part, index) =>
    part.match ? (
      <mark
        key={index}
        className="bg-transparent font-medium text-fg-primary underline underline-offset-2"
      >
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  );
}

export function SearchSummary({
  query,
  search,
  showHidden,
  onShowHidden,
}: {
  query: string;
  search: ReturnType<typeof useFileSearch>;
  showHidden: boolean;
  onShowHidden(): void;
}) {
  const { found, error, pending } = search;
  if (error)
    return (
      <p role="alert" className="px-ds-3 py-ds-2 text-ui text-fg-secondary">
        {error}
      </p>
    );
  if (!found)
    return (
      <ul className="m-0 list-none p-0">
        <LoadingRows depth={0} count={4} />
      </ul>
    );
  const { files, total, hidden, partial } = found;
  const are = hidden === 1 ? "1 hidden file does." : `${hidden} hidden files do.`;
  return (
    <div role="status" className="space-y-ds-2 px-ds-3 py-ds-2 text-ui text-fg-secondary">
      {files.length ? (
        <p className="text-xs">
          {total > files.length
            ? `Best ${files.length} of ${total.toLocaleString("en-US")} files.`
            : `${total} ${total === 1 ? "file" : "files"}.`}
          {!showHidden && hidden > 0 && " Hidden files are not included."}
          {partial && " This project is too large to search all of it."}
        </p>
      ) : (
        !pending && (
          <>
            <p>
              No {showHidden ? "" : "visible "}files match “{query.trim()}”.
              {!showHidden && hidden > 0 && ` ${are}`}
              {partial && " This project is too large to search all of it."}
            </p>
            {!showHidden && hidden > 0 && (
              <Button variant="outline" onClick={onShowHidden}>
                Show hidden files
              </Button>
            )}
          </>
        )
      )}
    </div>
  );
}
