/**
 * What an attached page may do wherever Concors shows it: run its own inline script and styles and
 * show images and media it carries. It loads nothing from the network, submits no form anywhere,
 * and changes no base address. Its frame adds that it runs in an opaque origin with no way out.
 */
export const DEMO_POLICY =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'";

/** The sandbox an attached page's frame gets: scripts and forms, and nothing that leaves it. */
export const DEMO_SANDBOX = "allow-scripts allow-forms";

/** The page as text, for a frame served under `DEMO_POLICY` (the desktop app's `mcpapp:`). */
export function demoText(data: string): string {
  return new TextDecoder().decode(Uint8Array.from(atob(data), (char) => char.charCodeAt(0)));
}

/** The page with the policy inside it, as a `data:` address for a frame where no header can carry it. */
export function demoDataUrl(data: string): string {
  const file = btoa(
    `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${DEMO_POLICY}">` +
      atob(data),
  );
  return `data:text/html;base64,${file}`;
}

/** Run the demo in an opaque-origin frame, never in the Concors web app or the wrapper page. */
export function staticDemo(data: string): string {
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${DEMO_POLICY}; frame-src data:"><title>Concors demo</title><style>html,body,iframe{width:100%;height:100%;margin:0;border:0;display:block}</style><iframe title="Interactive demo" sandbox="${DEMO_SANDBOX}" referrerpolicy="no-referrer" src="${demoDataUrl(data)}"></iframe>`;
}
