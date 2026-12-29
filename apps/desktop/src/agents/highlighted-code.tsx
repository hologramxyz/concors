// DOM adaptation of Paseo highlighted-code-block.tsx; Apache-2.0.
// Copyright (c) 2025-present Mohamed Boudra. See third-party/paseo-LICENSE.
import { useMemo } from "react";
import { highlightToKeyedLines } from "./paseo/highlight-cache";
import { SYNTAX_COLORS } from "../theme/syntax-palette";
import { diffLineKinds } from "./diff-lines";
/** Fills under plain text, as in Changes: coloured text on them is too faint in a bubble. */
const DIFF_LINE = {
  added: "bg-status-success-bg",
  removed: "bg-status-danger-bg",
};
const LANGUAGE_ALIASES: Record<string, string> = {
  typescript: "ts",
  javascript: "js",
  python: "py",
  rust: "rs",
  golang: "go",
  "c++": "cpp",
  csharp: "cs",
  "c#": "cs",
  objc: "m",
  "objective-c": "m",
  markdown: "md",
  elixir: "ex",
};
/** Each line is a block as wide as the longest, so its fill runs the whole width when it scrolls. */
function DiffCode({ code }: { code: string }) {
  const lines = code.split("\n");
  const kinds = diffLineKinds(lines);
  return (
    <code className="inline-block min-w-full">
      {lines.map((line, index) => {
        const kind = kinds[index];
        return (
          <span key={index} className={`block ${kind ? DIFF_LINE[kind] : ""}`}>
            {line}
            {index < lines.length - 1 ? "\n" : ""}
          </span>
        );
      })}
    </code>
  );
}
export default function HighlightedCode({
  code,
  language,
}: {
  code: string;
  language: string | null;
}) {
  const normalized = language?.trim().split(/\s+/)[0]?.toLowerCase().replace(/^\./, "") ?? "";
  const ext = LANGUAGE_ALIASES[normalized] ?? normalized;
  const lines = useMemo(() => highlightToKeyedLines(code, ext || null), [code, ext]);
  if (ext === "diff" || ext === "patch") return <DiffCode code={code} />;
  if (!lines) return <code>{code}</code>;
  return (
    <code>
      {lines.map((line, index) => (
        <span key={line.key}>
          {line.tokens.map(({ key, token }) =>
            token.style ? (
              <span
                key={key}
                className="syntax-token"
                data-syntax={token.style}
                style={{ color: SYNTAX_COLORS[token.style] }}
              >
                {token.text}
              </span>
            ) : (
              <span key={key}>{token.text}</span>
            ),
          )}
          {index < lines.length - 1 ? "\n" : ""}
        </span>
      ))}
    </code>
  );
}
