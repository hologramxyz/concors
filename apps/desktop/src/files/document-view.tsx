import { useEffect, useState } from "react";
import mammoth from "mammoth";

export default function DocumentView({ data }: { data: Uint8Array<ArrayBuffer> }) {
  const [result, setResult] = useState<{ text: string } | { error: true }>();
  useEffect(() => {
    let cancelled = false;
    mammoth.extractRawText({ arrayBuffer: data.buffer }).then(
      ({ value }) => {
        if (!cancelled) setResult({ text: value.trim() });
      },
      () => {
        if (!cancelled) setResult({ error: true });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [data]);
  if (!result || "error" in result)
    return (
      <p role={result ? "alert" : "status"} className="p-ds-4 text-ui text-fg-secondary">
        {result ? "This Word document couldn’t be opened." : "Opening Word document…"}
      </p>
    );
  return (
    <article className="selectable h-full overflow-auto px-ds-gutter py-ds-group">
      <div className="mx-auto max-w-ds-reading">
        <p className="mb-4 text-xs text-fg-secondary">Text only, without formatting or images</p>
        <div className="text-ui leading-relaxed break-words whitespace-pre-wrap">
          {result.text || "This document has no text."}
        </div>
      </div>
    </article>
  );
}
