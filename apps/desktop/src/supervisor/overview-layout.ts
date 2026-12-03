import { useSyncExternalStore } from "react";
import {
  OVERVIEW_SUPERVISOR_KEY,
  OVERVIEW_VIEW_KEY,
  savedOverviewView,
  savedSupervisorOpen,
  supervisorShown,
  type OverviewView,
} from "./overview-model";

/*
 * Overview's page layout, shared by the page and the title bar above it (whose "Ask Supervisor"
 * shows while the panel is folded): List or Board, and whether the Supervisor panel is open. The
 * layout and the list's panel choice are remembered across launches; on the board the panel
 * starts folded each time, so its columns get the width, and so it does on a narrow page, where it
 * opens over the list (see `supervisorShown`).
 */
interface Layout {
  view: OverviewView;
  listSupervisor: boolean;
  boardSupervisor: boolean | null;
  narrow: boolean;
  narrowSupervisor: boolean | null;
}

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The layout still changes for this window when storage is unavailable.
  }
};

let layout: Layout | null = null;
const listeners = new Set<() => void>();
const current = (): Layout =>
  (layout ??= {
    view: savedOverviewView(read(OVERVIEW_VIEW_KEY)),
    listSupervisor: savedSupervisorOpen(read(OVERVIEW_SUPERVISOR_KEY)),
    boardSupervisor: null,
    narrow: false,
    narrowSupervisor: null,
  });
const update = (next: Layout) => {
  layout = next;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function setOverviewView(view: OverviewView) {
  const was = current();
  if (was.view === view) return;
  write(OVERVIEW_VIEW_KEY, view);
  update({ ...was, view, boardSupervisor: null });
}

/** Overview's page became narrow, or wide again: a narrow page starts with the panel folded. */
export function setOverviewNarrow(narrow: boolean) {
  const was = current();
  if (was.narrow === narrow) return;
  update({ ...was, narrow, narrowSupervisor: null });
}

export function setSupervisorOpen(open: boolean) {
  const was = current();
  if (was.narrow) return update({ ...was, narrowSupervisor: open });
  if (was.view === "board") return update({ ...was, boardSupervisor: open });
  write(OVERVIEW_SUPERVISOR_KEY, open ? "open" : "folded");
  update({ ...was, listSupervisor: open });
}

export function useOverviewLayout() {
  const value = useSyncExternalStore(subscribe, current);
  return {
    view: value.view,
    supervisorOpen: supervisorShown(
      value.view,
      value.listSupervisor,
      value.boardSupervisor,
      value.narrow ? value.narrowSupervisor : undefined,
    ),
    narrow: value.narrow,
  };
}
