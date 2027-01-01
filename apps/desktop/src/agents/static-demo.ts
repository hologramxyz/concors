/**
 * A page an agent attached runs from its saved file, with no server: its scripts work, but only
 * inside a sandboxed frame with an opaque origin and a policy that allows no request at all, so
 * it can reach neither Concors nor the network.
 */
export const DEMO_POLICY =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'";

/** Permit local interactions in the browser without granting same-origin or popup access. */
export const DEMO_SANDBOX = "allow-scripts allow-forms";

/**
 * Goes ahead of the page. The policy allows no request, and a link out of the page would only
 * replace it with a blocked frame, so links elsewhere do nothing; links within the page work.
 */
const HEAD =
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${DEMO_POLICY}">` +
  `<script>addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[href],area[href]");if(a&&a.getAttribute("href").charAt(0)!=="#")e.preventDefault()},true)</script>`;

/** The page with the policy inside it, as a `data:` address for a frame where no header can carry it. */
export function demoDataUrl(data: string): string {
  const file = btoa(HEAD + atob(data));
  return `data:text/html;base64,${file}`;
}

/** The page as text with the policy ahead of it, for a frame or web view that takes a document. */
export function demoDocument(data: string): string {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return HEAD + new TextDecoder().decode(bytes);
}

/** Run the demo in an opaque-origin frame, never in the Concors web app or the wrapper page. */
export function staticDemo(data: string): string {
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${DEMO_POLICY}; frame-src data:"><title>Concors demo</title><style>html,body,iframe{width:100%;height:100%;margin:0;border:0;display:block}</style><iframe title="Interactive demo" sandbox="${DEMO_SANDBOX}" referrerpolicy="no-referrer" src="${demoDataUrl(data)}"></iframe>`;
}
