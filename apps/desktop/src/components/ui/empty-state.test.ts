import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { expect, it } from "vitest";

/**
 * Every empty state is EmptyState, full or compact. Two things give a hand-drawn one away: words
 * such as "No projects yet" written straight into the page, and a paragraph drawn only when a list
 * is empty (`!rows.length && <p>…`). EmptyState takes its words as a prop, so it has neither.
 */
const EMPTY_WORDS =
  /^\s*(No|Nothing|None)\s[a-z]|^\s*(Sign in|Connect)\b.* to (see|manage|use|add|load|browse)\b/i;
const DRAWN = new Set(["p", "li", "div", "span", "h1", "h2", "h3", "h4"]);

/** What reads the same and is not an empty state: a value, a tool's own output, a status or a note. */
const NOT_EMPTY_STATES: Record<string, readonly string[]> = {
  // What a tool gave back, in its own block.
  "agents/timeline-item.tsx": [
    "No file content returned.",
    "No diff returned.",
    "No arguments",
    "No output",
  ],
  // One step's summary.
  "agents/sub-agent-view.tsx": ["No steps reported."],
  // Values in a row, a summary or a badge.
  "machines/create-machine-dialog.tsx": ["No optional tools selected", "No payment method"],
  "pull-requests/page.tsx": ["None by you on loaded pages", "None opened by you"],
  "schedules/page.tsx": ["No upcoming runs"],
  "settings/billing-section.tsx": ["No card yet"],
  "team/agent-bot-page.tsx": ["No Concors credits"],
  "team/usage.tsx": ["No charge"],
  // Notes and errors.
  "files/binary-tab.tsx": ["No viewer for this format. Showing"],
  "machines/machines-view.tsx": [
    "No server was created. Try again or remove it in the Concors desktop app.",
  ],
  "settings/mcp-settings.tsx": ["No sign-in needed."],
  "team/automations.tsx": ["Choose at least one day."],
};

/** Whether a condition holds when a list has nothing in it. */
const isEmptyTest = (node: ts.Expression): boolean => {
  if (ts.isParenthesizedExpression(node)) return isEmptyTest(node.expression);
  const text = node.getText();
  if (ts.isBinaryExpression(node) && node.operatorToken.getText() === "&&")
    return isEmptyTest(node.left) || isEmptyTest(node.right);
  return /^!(?!!)[\w.?]+\.length$|\.length === 0$/.test(text);
};
const unwrap = (node: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node;

/** The hand-drawn empty states in one file, each as the words it shows. */
export function strayEmptyStates(source: string): string[] {
  const file = ts.createSourceFile(
    "file.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const strays = new Set<string>();
  const clean = (text: string) => text.replace(/\s+/g, " ").trim();
  /** A plain element holding only words, drawn because a list is empty. */
  const drawn = (branch: ts.Expression) => {
    const element = unwrap(branch);
    if (!ts.isJsxElement(element) || !DRAWN.has(element.openingElement.tagName.getText())) return;
    if (/role="alert"/.test(element.openingElement.getText())) return;
    const words = clean(element.children.map((child) => child.getText()).join(""));
    // Anything more than words is a layout, and what ends in an ellipsis is loading.
    if (/<\w|…$/.test(words)) return;
    strays.add(words);
  };
  /** The strings an expression in the page can show. */
  const shown = (node: ts.Expression): void => {
    const value = unwrap(node);
    if (ts.isStringLiteralLike(value)) {
      if (EMPTY_WORDS.test(value.text)) strays.add(clean(value.text));
    } else if (ts.isConditionalExpression(value)) {
      shown(value.whenTrue);
      shown(value.whenFalse);
    } else if (ts.isBinaryExpression(value)) shown(value.right);
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node) && EMPTY_WORDS.test(node.text)) strays.add(clean(node.text));
    if (ts.isJsxExpression(node) && node.expression && !ts.isJsxAttribute(node.parent))
      shown(node.expression);
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
      isEmptyTest(node.left)
    )
      drawn(node.right);
    if (ts.isConditionalExpression(node) && isEmptyTest(node.condition)) drawn(node.whenTrue);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return [...strays];
}

it("finds an empty state drawn by hand, and leaves EmptyState alone", () => {
  expect(
    strayEmptyStates(`<ul>{!rows.length && <p className="text-xs">No rows yet.</p>}</ul>`),
  ).toEqual(["No rows yet."]);
  expect(strayEmptyStates(`rows.length === 0 ? <p>Start a chat to begin</p> : list`)).toEqual([
    "Start a chat to begin",
  ]);
  expect(strayEmptyStates(`<li>{filter ? "No matching files" : "Files"}</li>`)).toEqual([
    "No matching files",
  ]);
  expect(
    strayEmptyStates(`<>{!rows.length && <EmptyState compact title="No rows yet" />}</>`),
  ).toEqual([]);
});

it("every empty state in the app uses EmptyState, full or compact", () => {
  const src = fileURLToPath(new URL("../..", import.meta.url));
  const strays: Record<string, string[]> = {};
  for (const file of readdirSync(src, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".tsx") || /\.(stories|test)\./.test(file)) continue;
    const found = strayEmptyStates(readFileSync(join(src, file), "utf8")).filter(
      (words) => !NOT_EMPTY_STATES[file]?.includes(words),
    );
    if (found.length) strays[file] = found;
  }
  // Use <EmptyState> (components/ui/empty-state.tsx). Only what is not an empty state goes on the list.
  expect(strays).toEqual({});
});
