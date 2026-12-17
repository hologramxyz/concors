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
      <p role={result ? "alert" : "status"} className="p-4 text-sm text-muted-foreground">
        {result ? "This Word document couldn’t be opened." : "Opening Word document…"}
      </p>
    );
  return (
    <article className="selectable h-full overflow-auto p-5">
      <div className="mx-auto max-w-3xl">
        <p className="mb-4 text-xs text-muted-foreground">
          Text preview · Formatting and images are not shown
        </p>
        <div className="text-sm leading-relaxed break-words whitespace-pre-wrap">
          {result.text || "This document has no text."}
        </div>
      </div>
    </article>
  );
}
