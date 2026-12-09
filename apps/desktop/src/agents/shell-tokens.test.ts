import { expect, it } from "vitest";
import { shellTokens } from "./shell-tokens";

const styled = (command: string) =>
  shellTokens(command)
    .filter((token) => token.style)
    .map((token) => `${token.style}:${token.text}`);

it("keeps the command's text exactly, whatever it holds", () => {
  for (const command of [
    "rm -rf /tmp/qa-ui2 && mkdir -p /tmp/qa-ui2/{a,b}/{work,shots,specs}",
    `for x in "a 7429 1420" "b 7430 1421"; do set -- $x; cat > /tmp/$1/c.ts <<EOF\nimport x\nEOF\ndone`,
    "echo 'unclosed",
    "env -u CLAUDE_CONFIG_DIR CONCORS_DATA_DIR=/tmp/$1/daemon setsid nohup node --x e2e/d.ts > /tmp/d.log 2>&1 < /dev/null &",
    "",
  ])
    expect(
      shellTokens(command)
        .map((token) => token.text)
        .join(""),
    ).toBe(command);
});

it("colors each command, its flags, joins and redirections", () => {
  expect(styled("rm -rf /tmp/qa && mkdir -p /tmp/qa | grep -v x > out.log 2>&1")).toEqual([
    "function:rm",
    "attribute:-rf",
    "operator:&&",
    "function:mkdir",
    "attribute:-p",
    "operator:|",
    "function:grep",
    "attribute:-v",
    "operator:>",
    "operator:2>&1",
  ]);
});

it("colors quoted text, variables, loops and comments", () => {
  expect(styled("for x in \"a 1\" 'b'; do echo $x ${HOME}; done # tidy")).toEqual([
    "keyword:for",
    "variable:x",
    "keyword:in",
    'string:"a 1"',
    "string:'b'",
    "operator:;",
    "keyword:do",
    "function:echo",
    "variable:$x",
    "variable:${HOME}",
    "operator:;",
    "keyword:done",
    "comment:# tidy",
  ]);
});

it("reads the command past environment settings and wrappers like env and sudo", () => {
  expect(styled("CI=1 sudo pnpm test")).toEqual([
    "property:CI",
    "operator:=",
    "function:sudo",
    "function:pnpm",
  ]);
  // A word that only looks like a keyword or setting, as an argument, is just an argument.
  expect(styled("echo done x=1")).toEqual(["function:echo"]);
});

it("does not take a # inside a word, or a URL fragment, for a comment", () => {
  expect(styled("curl https://example.com/a#b")).toEqual(["function:curl"]);
});
