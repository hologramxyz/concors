/** Local only. No page data or navigation commands travel over the workspace protocol. */
export interface BrowserStatus {
  url: string | null;
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
  error: string | null;
}

export interface BrowserBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  viewport: number;
}

export type BrowserAction =
  | { kind: "navigate"; url: string }
  | { kind: "place"; bounds: BrowserBounds | null }
  | { kind: "back" | "forward" | "reload" | "status" | "close" };

export type BrowserCommand = (id: string, action: BrowserAction) => Promise<BrowserStatus>;

/** Keep hide/close behind any in-flight creation, even if that navigation fails. */
export function browserSession(id: string, command: BrowserCommand) {
  let pending = Promise.resolve();
  return (action: BrowserAction) => {
    const result = pending.then(() => command(id, action));
    pending = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };
}

/** AppKit views sit above the DOM, including above our dialogs and menus. */
export function browserBounds(element: HTMLElement): BrowserBounds | null {
  if (document.hidden) return null;
  const overlays = document.querySelectorAll(
    '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-slot="popover-content"]',
  );
  for (const overlay of overlays) {
    if (overlay.getClientRects().length) return null;
  }
  const { x, y, width, height } = element.getBoundingClientRect();
  if (!width || !height || document.elementFromPoint(x + width / 2, y + height / 2) !== element)
    return null;
  return { x, y, width, height, viewport: window.innerWidth };
}
