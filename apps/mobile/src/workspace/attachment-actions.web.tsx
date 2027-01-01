export async function saveAttachment(name: string, data: string) {
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/**
 * The page one frame down, inside a wrapper whose policy allows only `data:` frames: its scripts
 * run, but neither they nor a link can send the frame to another address. A `data:` frame takes
 * on the wrapper's policy as well as its own, so the wrapper allows what the page's does.
 */
export function framedPage(html: string): string {
  let binary = "";
  const bytes = new TextEncoder().encode(html);
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'; frame-src data:"><style>html,body,iframe{width:100%;height:100%;margin:0;border:0;display:block}</style><iframe title="Page" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer" src="data:text/html;base64,${btoa(binary)}"></iframe>`;
}

export function AttachmentDemo({ html, close }: { html: string; close: () => void }) {
  return (
    <div
      role="dialog"
      aria-label="HTML preview"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100,
        display: "flex",
        flexDirection: "column",
        backgroundColor: "white",
      }}
    >
      <button style={{ minHeight: 44 }} onClick={close}>
        Close preview
      </button>
      <iframe
        title="HTML preview"
        sandbox="allow-scripts allow-forms"
        referrerPolicy="no-referrer"
        style={{ flex: 1, border: 0 }}
        srcDoc={framedPage(html)}
      />
    </div>
  );
}
