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
