/** Run the demo in an opaque-origin frame, never in the Concors web app or the wrapper page. */
export function staticDemo(data: string): string {
  const policy =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'";
  const file = btoa(
    `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">` +
      atob(data),
  );
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}; frame-src data:"><title>Concors demo</title><style>html,body,iframe{width:100%;height:100%;margin:0;border:0;display:block}</style><iframe title="Interactive demo" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer" src="data:text/html;base64,${file}"></iframe>`;
}
