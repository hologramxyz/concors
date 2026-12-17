import { isWithin, movedPath } from "./paths";

export const SELECTED = 1;
export const CURSOR = 2;
export const DROP = 4;

/**
 * Where the person is in one project's tree: what is open, selected and focused. Kept outside
 * React, so moving through a folder of two thousand files redraws two rows rather than all of
 * them, and so the tree is as it was after switching project and back.
 */
export class TreeStore {
  /** The folder shown on its own, or "" for the project. */
  root = "";
  cursor: string | null = null;
  selected: ReadonlySet<string> = new Set();
  /** The folder a drag would drop into, and what dropping would do. */
  drop: string | null = null;
  dropText = "";
  /** What is being dragged from this tree. */
  dragged: readonly string[] = [];
  /** A row to bring into view, or to focus, once its folder has loaded. */
  reveal: string | null = null;
  focus: string | null = null;
  scrollTop = 0;
  /** The open file last brought into view, so folders closed since then stay closed. */
  followed: string | null = null;
  private anchor: string | null = null;
  private passing = false;
  private expanded = new Set<string>();
  private version = 0;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.version;
  private changed() {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  // Remembered without telling anyone: nothing on screen depends on these until they are read.
  want(what: "focus" | "reveal", path: string | null) {
    this[what] = path;
  }
  drag(paths: readonly string[]) {
    this.dragged = paths;
  }
  scrolled(top: number) {
    this.scrollTop = top;
  }
  /** Whether this file has yet to be brought into view; asking counts as doing it. */
  follow(path: string) {
    const fresh = this.followed !== path;
    this.followed = path;
    return fresh;
  }

  isOpen = (path: string) => this.expanded.has(path);
  setOpen(path: string, open: boolean) {
    if (open === this.expanded.has(path)) return;
    if (open) this.expanded.add(path);
    else this.expanded.delete(path);
    this.changed();
  }
  expand(paths: readonly string[]) {
    const closed = paths.filter((path) => path && !this.expanded.has(path));
    if (!closed.length) return;
    for (const path of closed) this.expanded.add(path);
    this.changed();
  }
  collapseAll() {
    this.expanded.clear();
    this.cursor = null;
    this.selected = new Set();
    this.changed();
  }
  enter(folder: string) {
    this.root = folder;
    this.cursor = null;
    this.selected = new Set();
    this.changed();
  }

  /** A row answers for every folder joined into it, so `head` and `tail` both name it. */
  flags(head: string, tail: string): number {
    const names = (path: string | null) =>
      path !== null && isWithin(head, path) && isWithin(path, tail);
    let flags = 0;
    if (names(this.cursor)) flags |= CURSOR;
    if (names(this.drop)) flags |= DROP;
    if (this.selected.has(head) || this.selected.has(tail)) flags |= SELECTED;
    return flags;
  }

  /** `passing` is for a click that opened a folder: it says where, not that the folder is chosen. */
  select(path: string | null, passing = false) {
    this.cursor = path;
    this.anchor = path;
    this.selected = new Set(path === null ? [] : [path]);
    this.passing = passing;
    this.changed();
  }
  toggle(path: string) {
    // A folder opened on the way to its files would otherwise be deleted along with them.
    const before = this.passing && !this.selected.has(path) ? [] : [...this.selected];
    this.passing = false;
    this.selected = new Set(
      before.includes(path)
        ? before.filter((other) => other !== path)
        : [...before.filter((other) => !isWithin(other, path) && !isWithin(path, other)), path],
    );
    this.cursor = path;
    this.anchor = path;
    this.changed();
  }
  /** Everything between the last plain click and here, in the order the rows are shown. */
  selectTo(path: string, rows: readonly string[]) {
    const from = rows.indexOf(this.anchor ?? this.cursor ?? path);
    const to = rows.indexOf(path);
    this.anchor = rows[from] ?? path;
    this.passing = false;
    this.cursor = path;
    this.selected = new Set(
      from < 0 || to < 0
        ? [path]
        : rows
            .slice(Math.min(from, to), Math.max(from, to) + 1)
            // Ending inside a folder means those files, not all of the folder.
            .filter((other) => other === path || !isWithin(other, path)),
    );
    this.changed();
  }
  setDrop(path: string | null, text = "") {
    if (path === this.drop && text === this.dropText) return;
    this.drop = path;
    this.dropText = text;
    this.changed();
  }

  moved(from: string, to: string) {
    const follow = (path: string) => movedPath(path, from, to) ?? path;
    this.expanded = new Set([...this.expanded].map(follow));
    this.selected = new Set([...this.selected].map(follow));
    this.cursor = this.cursor === null ? null : follow(this.cursor);
    this.root = follow(this.root);
    this.changed();
  }
  removed(paths: readonly string[]) {
    const gone = (path: string) => paths.some((removed) => isWithin(removed, path));
    this.expanded = new Set([...this.expanded].filter((path) => !gone(path)));
    this.selected = new Set([...this.selected].filter((path) => !gone(path)));
    if (this.cursor !== null && gone(this.cursor)) this.cursor = null;
    this.changed();
  }
}
