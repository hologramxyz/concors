import { useMemo } from "react";
import { SYNTAX_COLORS } from "../theme/syntax-palette";
import { shellTokens } from "./shell-tokens";

/**
 * A shell command colored as code blocks color code, so what an agent ran reads at a glance: each
 * command, its flags, quoted text, variables, and the joins and redirections between them. Plain
 * words keep the surrounding ink.
 */
export function ShellCommand({ command }: { command: string }) {
  const tokens = useMemo(() => shellTokens(command), [command]);
  return (
    <span data-shell-command>
      {tokens.map((token, index) =>
        token.style ? (
          <span
            // The tokens of one command never move, so their place is a stable key.
            key={index}
            className="syntax-token"
            data-syntax={token.style}
            style={{ color: SYNTAX_COLORS[token.style] }}
          >
            {token.text}
          </span>
        ) : (
          <span key={index}>{token.text}</span>
        ),
      )}
    </span>
  );
}
