// CodeMirror counts each line break as one position. Keep the original
// separators alongside its document so saving an edit preserves untouched bytes.
import {
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  StateEffect,
  StateField,
  Text,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { clampCaret } from "./editor-selection";

const lineBreak = /\r\n?|\n/;

const lineSeparator = new Compartment();
export const diskUpdate = Annotation.define<boolean>();

function parseEditorSource(source: string, fallback = "\n") {
  const endings = source.match(/\r\n?|\n/g) ?? [];
  const first = endings[0];
  return {
    doc: Text.of(source.split(lineBreak)),
    endings,
    separator: first && endings.every((ending) => ending === first) ? first : fallback,
  };
}

const replaceLineEndings = StateEffect.define<readonly string[]>();

const editorLineEndings = StateField.define<readonly string[]>({
  create: () => [],
  update(endings, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(replaceLineEndings)) return effect.value;
    }
    if (!transaction.docChanged) return endings;

    const next: string[] = [];
    const { doc, lineBreak } = transaction.startState;
    let copied = 0;
    transaction.changes.iterChanges((from, to, _fromAfter, _toAfter, inserted) => {
      const start = doc.lineAt(from).number - 1;
      const end = doc.lineAt(to).number - 1;
      while (copied < start) next.push(endings[copied++]);
      for (let line = 1; line < inserted.lines; line++) next.push(lineBreak);
      copied = end;
    });
    while (copied < endings.length) next.push(endings[copied++]);
    return next;
  },
});

export function serializeEditorSource(state: EditorState): string {
  const endings = state.field(editorLineEndings);
  const parts: string[] = [];
  const lines = state.doc.iterLines();
  for (let line = lines.next(), index = 0; !line.done; line = lines.next(), index++) {
    parts.push(line.value, endings[index] ?? "");
  }
  return parts.join("");
}

export function openEditorSource(content: string) {
  const { doc, endings, separator } = parseEditorSource(content);
  return {
    doc,
    extensions: [
      lineSeparator.of(EditorState.lineSeparator.of(separator)),
      editorLineEndings.init(() => endings),
    ],
  };
}

function changedSpan(before: string, after: string) {
  let from = 0;
  let to = before.length;
  let end = after.length;
  while (from < to && from < end && before[from] === after[from]) from++;
  while (to > from && end > from && before[to - 1] === after[end - 1]) {
    to--;
    end--;
  }
  return { from, to, end };
}

export function refreshEditorSource(
  state: EditorState,
  content: string,
): TransactionSpec | undefined {
  if (serializeEditorSource(state) === content) return;
  const { doc, endings, separator } = parseEditorSource(content, state.lineBreak);
  const text = doc.toString();
  const { from, to, end } = changedSpan(state.doc.toString(), text);
  const changes = state.changes({ from, to, insert: doc.slice(from, end) });
  return {
    changes,
    selection: EditorSelection.create(
      state.selection.ranges.map((range) => {
        if (range.from >= to || range.to <= from) return range.map(changes, 1);
        return EditorSelection.cursor(clampCaret(text, range.from));
      }),
      state.selection.mainIndex,
    ),
    effects: [
      lineSeparator.reconfigure(EditorState.lineSeparator.of(separator)),
      replaceLineEndings.of(endings),
    ],
    annotations: [diskUpdate.of(true), Transaction.addToHistory.of(false)],
  };
}
