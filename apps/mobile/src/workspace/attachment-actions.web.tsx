export async function saveAttachment(name: string, data: string) {
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export function AttachmentDemo({ html, close }: { html: string; close: () => void }) {
  return (
    <div
      role="dialog"
      aria-label="Interactive demo"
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
        Close demo
      </button>
      <iframe
        title="Interactive demo"
        sandbox="allow-scripts allow-forms"
        referrerPolicy="no-referrer"
        style={{ flex: 1, border: 0 }}
        srcDoc={html}
      />
    </div>
  );
}
