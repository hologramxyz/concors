/**
 * Only the external browser gets the interactive copy. Keep the original document
 * inside a sandboxed data URL, even when the wrapper itself is a same-origin blob.
 */
export const DEMO_POLICY =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'";

/** Permit local interactions in the browser without granting same-origin or popup access. */
export const DEMO_SANDBOX = "allow-scripts allow-forms";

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
