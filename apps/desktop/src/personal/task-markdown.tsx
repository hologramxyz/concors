import { useState } from "react";
import { reviewParagraphs } from "./brief";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

// The preview is read-only. Only TaskMedia may load images, from the current session.
export function TaskMarkdown({ children }: { children: string }) {
  return (
    <div className="chat-markdown selectable min-w-0 wrap-anywhere" data-task-markdown="">
      <Markdown
        remarkPlugins={[remarkGfm]}
        disallowedElements={["a"]}
        unwrapDisallowed
        components={{
          img: ({ alt }) => alt || null,
          input: ({ checked }) => (checked ? "☑ " : "☐ "),
          p: ({ node, children: content }) => {
            // Preserve literal line continuations in unfenced shell examples. Markdown
            // otherwise consumes the trailing backslash and the next line's indentation.
            const position = node?.position;
            const raw = position && children.slice(position.start.offset, position.end.offset);
            return (
              <p className="whitespace-pre-wrap">{raw && /\\\r?\n/.test(raw) ? raw : content}</p>
            );
          },
        }}
      >
        {children}
      </Markdown>
    </div>
  );
}

export function TaskPreview({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const paragraphs = reviewParagraphs(text);
  if (!paragraphs) return <TaskMarkdown>{text}</TaskMarkdown>;
  return (
    <div className="grid min-w-0 gap-ds-2">
      {expanded ? (
        <TaskMarkdown>{text}</TaskMarkdown>
      ) : (
        <div
          data-task-preview=""
          className="selectable grid gap-ds-2 text-ui leading-relaxed wrap-anywhere"
        >
          {paragraphs.map((part, index) => (
            <p key={index}>{part}</p>
          ))}
        </div>
      )}
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="w-fit rounded-ds-sm text-xs text-fg-secondary underline-offset-2 outline-none hover:text-fg-primary hover:underline focus-visible:ring-1 focus-visible:ring-focus"
      >
        {expanded ? "Show less" : "Show details"}
      </button>
    </div>
  );
}
