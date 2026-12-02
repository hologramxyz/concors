import type { HighlightStyle } from "@getpaseo/highlight";

export interface ShellToken {
  text: string;
  /** How to color it, as code blocks color their tokens; null is plain text. */
  style: HighlightStyle | null;
}

/** Words a shell treats as its own: loops, conditions, and the builtins agents use most. */
const KEYWORDS = new Set([
  "if",
  "then",
  "else",
  "elif",
  "fi",
  "for",
  "while",
  "until",
  "do",
  "done",
  "case",
  "esac",
  "in",
  "function",
  "select",
  "time",
]);
/** Joins and redirections, longest first so `&&` is not read as two `&`. */
const OPERATORS = ["&&", "||", ">>", "2>&1", "&>", "<<", "|&", "|", ";", "&", ">", "<"];
/** Words after which the next word is a command again, not an argument. */
const COMMAND_STARTS = new Set(["&&", "||", "|", "|&", ";", "&", "then", "else", "do", "!", "("]);

/**
 * Colors a shell command for reading at a glance, as an editor would: the command each part runs,
 * its flags, quoted text, variables, joins and redirections, comments. It is a reading aid, not a
 * parser: an unclosed quote or an unusual construct colors what it can and leaves the rest plain,
 * and the text is always exactly the command's.
 */
export function shellTokens(command: string): ShellToken[] {
  const tokens: ShellToken[] = [];
  const push = (text: string, style: ShellToken["style"]) => {
    const last = tokens[tokens.length - 1];
    if (last && last.style === style) last.text += text;
    else tokens.push({ text, style });
  };
  let expectCommand = true;
  // `for NAME in`, `select NAME in`, `case WORD in`: 1 once the keyword is read, 2 after its name.
  let loop = 0;
  let i = 0;
  while (i < command.length) {
    const char = command.charAt(i);
    const rest = command.slice(i);
    if (/\s/.test(char)) {
      const space = /^\s+/.exec(rest)?.[0] ?? char;
      // A new line starts a new command, as `;` does.
      if (space.includes("\n")) expectCommand = true;
      push(space, null);
      i += space.length;
      continue;
    }
    // A comment runs to the end of its line, but only where a word could start.
    if (char === "#" && (i === 0 || /\s/.test(command.charAt(i - 1)))) {
      const comment = /^#[^\n]*/.exec(rest)?.[0] ?? char;
      push(comment, "comment");
      i += comment.length;
      continue;
    }
    const operator = OPERATORS.find((op) => rest.startsWith(op));
    if (operator) {
      push(operator, "operator");
      i += operator.length;
      expectCommand = COMMAND_STARTS.has(operator);
      continue;
    }
    if (char === "'" || char === '"') {
      const end = command.indexOf(char, i + 1);
      const quoted = end < 0 ? rest : command.slice(i, end + 1);
      push(quoted, "string");
      i += quoted.length;
      expectCommand = false;
      continue;
    }
    if (char === "$") {
      const variable =
        /^\$(\{[^}]*\}?|\(|[A-Za-z_][A-Za-z0-9_]*|[0-9@#?*!$-])?/.exec(rest)?.[0] ?? char;
      push(variable, "variable");
      i += variable.length;
      if (variable === "$(") expectCommand = true;
      continue;
    }
    // A word: up to the next space, quote, variable or operator.
    const word = /^[^\s'"$;&|<>()]+/.exec(rest)?.[0] ?? char;
    i += word.length;
    if (word === "(" || word === ")") {
      push(word, "punctuation");
      expectCommand = word === "(";
      continue;
    }
    if (word === "in" && loop === 2) {
      push(word, "keyword");
      loop = 0;
      continue;
    }
    if (loop === 1) {
      push(word, "variable");
      loop = 2;
      continue;
    }
    if (KEYWORDS.has(word) && expectCommand) {
      push(word, "keyword");
      expectCommand = COMMAND_STARTS.has(word);
      if (word === "for" || word === "select" || word === "case") loop = 1;
      continue;
    }
    // NAME=value before a command sets its environment; the command is still to come.
    if (expectCommand && /^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) {
      const name = word.slice(0, word.indexOf("="));
      push(name, "property");
      push("=", "operator");
      if (word.length > name.length + 1) push(word.slice(name.length + 1), null);
      continue;
    }
    if (expectCommand) {
      push(word, "function");
      // `sudo`, `env`, `time` and friends run the next word as the command.
      expectCommand = /^(sudo|env|nohup|setsid|exec|xargs|command|builtin|nice)$/.test(word);
      continue;
    }
    push(word, /^--?[A-Za-z0-9]/.test(word) ? "attribute" : null);
  }
  return tokens;
}
