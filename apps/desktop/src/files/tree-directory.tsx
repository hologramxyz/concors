import { memo, useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useFolderLoader, useDirectory } from "./use-directory";
import { NameField } from "./name-field";
import { baseName, folderChain, visibleEntries } from "./paths";
import { rowIndent, useTree } from "./tree-context";
import { TreeRow } from "./tree-row";

/** What a folder holds, as rows. Open folders inside it hold their own. */
export function TreeDirectory({ path, depth }: { path: string; depth: number }) {
  const { project, showHidden, filter, searchable, generation, naming, settle } = useTree();
  const { listing, error, pending, retry } = useDirectory(project, path, generation);
  const entries = listing && visibleEntries(listing.entries, showHidden);
  const shown = entries?.filter(
    (entry) => entry.kind === "directory" || entry.name.toLowerCase().includes(filter),
  );
  const creating = naming?.kind === "create" && naming.folder === path ? naming : null;
  // Rows just arrived, or went: the one the person is waiting for may be among them.
  useEffect(settle, [listing, pending, showHidden, settle]);
  const note = { paddingLeft: rowIndent(depth) + 18 };
  return (
    <ul
      role="group"
      aria-label={path || `${project.name} files`}
      aria-busy={pending}
      className="m-0 list-none p-0"
    >
      {creating && (
        <li role="none">
          <CreateField key={creating.entryKind} entryKind={creating.entryKind} depth={depth} />
        </li>
      )}
      {error && (
        <li role="none">
          <div
            role="alert"
            className="flex flex-wrap items-center gap-ds-2 p-ds-3 text-ui text-fg-secondary"
          >
            {error}
            <Button variant="outline" onClick={retry}>
              Retry
            </Button>
          </div>
        </li>
      )}
      {!listing && pending && <LoadingRows depth={depth} count={depth ? 2 : 6} />}
      {shown?.map((entry) => (
        <li key={entry.path} role="none">
          {entry.kind === "directory" ? (
            <TreeFolder path={entry.path} depth={depth} />
          ) : naming?.kind === "rename" && naming.path === entry.path ? (
            <RenameField path={entry.path} entryKind="file" depth={depth} />
          ) : (
            <TreeRow head={entry.path} path={entry.path} kind={entry.kind} depth={depth} />
          )}
        </li>
      ))}
      {shown && !shown.length && !creating && (
        <li role="none" style={note}>
          <EmptyState
            compact
            inset="flush"
            title={
              filter
                ? "No matching files"
                : listing?.entries.length
                  ? "No visible files"
                  : "Empty folder"
            }
          />
        </li>
      )}
      {listing?.truncated && (
        <li role="none" style={note} className="py-ds-2 pr-ds-3 text-xs text-fg-secondary">
          {searchable
            ? "First 2,000 shown. Find the rest by name."
            : "Showing the first 2,000 entries. Browse this folder in a terminal to see all entries."}
        </li>
      )}
    </ul>
  );
}

const TreeFolder = memo(function TreeFolder({ path, depth }: { path: string; depth: number }) {
  const { store, project, peek, showHidden, naming, generation } = useTree();
  const open = useSyncExternalStore(store.subscribe, () => store.isOpen(path));
  const [, reloaded] = useState(0);
  const load = useFolderLoader(project);
  let chain = open ? folderChain(path, peek, showHidden) : [path];
  // A new entry goes in the folder that was chosen, so that one needs rows of its own.
  const chosen = naming?.kind === "create" ? chain.indexOf(naming.folder) : -1;
  if (chosen >= 0) chain = chain.slice(0, chosen + 1);
  const last = chain.at(-1) ?? path;
  // The last folder loads where its rows are shown. Those sharing the row have none of their own,
  // and one of them may have stopped being the only thing in the one before it.
  const joined = JSON.stringify(chain.slice(0, -1));
  useEffect(() => {
    const folders = JSON.parse(joined) as string[];
    if (!open) return;
    let stopped = false;
    void Promise.allSettled([...folders, last].map(load)).then(() => {
      if (!stopped) reloaded((count) => count + 1);
    });
    return () => {
      stopped = true;
    };
  }, [open, joined, last, load, generation]);
  return (
    <>
      {naming?.kind === "rename" && naming.path === last ? (
        <RenameField path={last} entryKind="directory" depth={depth} />
      ) : (
        <TreeRow head={path} path={last} kind="directory" depth={depth} open={open} />
      )}
      {open && <TreeDirectory key={last} path={last} depth={depth + 1} />}
    </>
  );
});

function CreateField({ entryKind, depth }: { entryKind: "file" | "directory"; depth: number }) {
  const { checkName, submitName, cancelName } = useTree();
  return (
    <NameField
      kind={entryKind}
      label={entryKind === "file" ? "New file path" : "New folder path"}
      indent={rowIndent(depth)}
      check={checkName}
      onSubmit={submitName}
      onCancel={cancelName}
    />
  );
}
function RenameField({
  path,
  entryKind,
  depth,
}: {
  path: string;
  entryKind: "file" | "directory";
  depth: number;
}) {
  const { checkName, submitName, cancelName } = useTree();
  return (
    <NameField
      kind={entryKind}
      label={`New name for ${baseName(path)}`}
      initial={baseName(path)}
      indent={rowIndent(depth)}
      check={checkName}
      onSubmit={submitName}
      onCancel={cancelName}
    />
  );
}

/** Where the rows will be. They wait a moment before showing, so a quick answer never flashes them. */
export function LoadingRows({ depth, count }: { depth: number; count: number }) {
  return Array.from({ length: count }, (_, index) => (
    <li
      key={index}
      role="none"
      aria-hidden
      data-loading-row
      style={{ paddingLeft: rowIndent(depth) + 18 }}
      className="flex h-[30px] animate-in items-center gap-1.5 delay-200 duration-(--ds-motion-duration-base) fade-in-0 fill-mode-both"
    >
      <span className="size-[18px] shrink-0 rounded-ds-sm bg-fill-control" />
      <span
        className="h-[10px] rounded-ds-sm bg-fill-control"
        style={{ width: `${[46, 32, 58, 40, 52, 28][index % 6]}%` }}
      />
    </li>
  ));
}
