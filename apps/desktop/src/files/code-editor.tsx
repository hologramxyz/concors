// CodeMirror integration informed by Paseo a7a708b file-pane/editor (Apache-2.0).
// See docs/project-files.md and third-party/paseo-LICENSE.
import { useEffect, useRef } from "react";
import {
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  Text,
  Transaction,
} from "@codemirror/state";
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, syntaxHighlighting } from "@codemirror/language";
import { openSearchPanel, searchKeymap } from "@codemirror/search";
import { createCodeMirrorHighlightStyle, getLanguageForFile } from "@getpaseo/highlight";
import { getCM, Vim, vim } from "@replit/codemirror-vim";
import type { FileLocation } from "./links";
import { SYNTAX_COLORS } from "../theme/syntax-palette";

const diskUpdate = Annotation.define<boolean>();
const lineBreak = /\r\n?|\n/;
const lineSeparator = (text: string, fallback = "\n") => {
  const endings = text.match(/\r\n?|\n/g);
  const first = endings?.[0];
  return first && endings.every((ending) => ending === first) ? first : fallback;
};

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
const saves = new WeakMap<object, () => void>();
Vim.defineEx("write", "w", (cm) => saves.get(cm)?.());

export default function CodeEditor({
  content,
  path,
  onChange,
  onSave,
  vimEnabled,
  wrap,
  location,
  navigation,
  readOnly = false,
  searchRequest = 0,
  focusLocation = true,
}: {
  content: string;
  path: string;
  onChange(content: string): void;
  onSave(): void;
  vimEnabled: boolean;
  wrap: boolean;
  location: FileLocation;
  navigation: number;
  readOnly?: boolean;
  searchRequest?: number;
  focusLocation?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const settings = useRef(new Compartment());
  const colorMode = useRef(new Compartment());
  const lineEndings = useRef(new Compartment());
  const callbacks = useRef({ onChange, onSave });
  useEffect(() => {
    callbacks.current = { onChange, onSave };
  }, [onChange, onSave]);
  const initial = useRef({ content, path });
  useEffect(() => {
    if (!host.current) return;
    const { content: text, path: filename } = initial.current;
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: Text.of(text.split(lineBreak)),
        extensions: [
          lineEndings.current.of(EditorState.lineSeparator.of(lineSeparator(text))),
          lineNumbers(),
          history(),
          drawSelection(),
          highlightActiveLine(),
          bracketMatching(),
          getLanguageForFile(filename)?.extension ?? [],
          syntaxHighlighting(createCodeMirrorHighlightStyle(SYNTAX_COLORS)),
          settings.current.of([]),
          colorMode.current.of([]),
          EditorView.contentAttributes.of({
            "aria-label": `Code editor: ${filename}`,
            spellcheck: "false",
            autocapitalize: "off",
            autocorrect: "off",
          }),
          keymap.of([
            {
              key: "Mod-s",
              preventDefault: true,
              run: () => {
                callbacks.current.onSave();
                return true;
              },
            },
            indentWithTab,
            ...defaultKeymap,
            ...historyKeymap,
            ...searchKeymap,
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((tr) => tr.annotation(diskUpdate)))
              callbacks.current.onChange(update.state.sliceDoc());
          }),
          EditorView.theme({
            "&": {
              height: "100%",
              backgroundColor: "var(--background)",
              color: "var(--foreground)",
              fontSize: "14px",
            },
            ".cm-scroller": {
              overflow: "auto",
              fontFamily: "var(--font-mono)",
              lineHeight: "1.65",
            },
            ".cm-content": { padding: "12px 0", caretColor: "var(--foreground)" },
            ".cm-gutters": {
              backgroundColor: "var(--background)",
              color: "var(--muted-foreground)",
              borderRight: "1px solid var(--border)",
            },
            ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "var(--muted)" },
            ".cm-cursor": { borderLeftColor: "var(--foreground)" },
            "&.cm-focused": { outline: "none" },
            ".cm-panels": { backgroundColor: "var(--background)", color: "var(--foreground)" },
            ".cm-textfield": {
              backgroundColor: "var(--background)",
              color: "var(--foreground)",
              border: "1px solid var(--border)",
            },
            ".cm-button": {
              backgroundImage: "none",
              backgroundColor: "var(--muted)",
              color: "var(--foreground)",
            },
            "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
              backgroundColor: "var(--selection)",
            },
          }),
        ],
      }),
    });
    view.current = editor;
    const theme = () =>
      editor.dispatch({
        // Syntax colors resolve through CSS without touching the document or history.
        // Only CodeMirror's built-in light/dark chrome needs reconfiguration.
        effects: colorMode.current.reconfigure(
          EditorView.theme({}, { dark: document.documentElement.classList.contains("dark") }),
        ),
      });
    theme();
    const observer = new MutationObserver(theme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      observer.disconnect();
      const cm = getCM(editor);
      if (cm) saves.delete(cm);
      editor.destroy();
      view.current = null;
    };
  }, []);
  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const cm = getCM(editor);
    if (cm) saves.delete(cm);
    editor.dispatch({
      effects: settings.current.reconfigure([
        vimEnabled && !readOnly ? vim() : [],
        wrap ? EditorView.lineWrapping : [],
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    });
    const next = getCM(editor);
    if (next) saves.set(next, () => callbacks.current.onSave());
  }, [vimEnabled, wrap, readOnly]);
  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const state = editor.state;
    if (state.sliceDoc() === content) return;
    const separator = lineSeparator(content, state.lineBreak);
    const doc = Text.of(content.split(lineBreak));
    const before = state.doc.toString();
    const after = doc.toString();
    const { from, to, end } = changedSpan(before, after);
    const replacement = after.slice(from, end);
    const changes = state.changes({ from, to, insert: doc.slice(from, end) });
    editor.dispatch({
      changes,
      selection: EditorSelection.create(
        state.selection.ranges.map((range) => {
          if (range.from >= to || range.to <= from) return range.map(changes, 1);
          const selected = before.slice(range.from, range.to);
          const match = selected ? replacement.indexOf(selected) : -1;
          if (match >= 0 && match === replacement.lastIndexOf(selected)) {
            const start = from + match;
            const finish = start + selected.length;
            return range.anchor < range.head
              ? EditorSelection.range(start, finish)
              : EditorSelection.range(finish, start);
          }
          return EditorSelection.cursor(changes.mapPos(range.head, 1));
        }),
        state.selection.mainIndex,
      ),
      effects: lineEndings.current.reconfigure(EditorState.lineSeparator.of(separator)),
      annotations: [diskUpdate.of(true), Transaction.addToHistory.of(false)],
    });
  }, [content]);
  useEffect(() => {
    const editor = view.current;
    if (!editor || !location.line) return;
    const line = editor.state.doc.line(Math.min(location.line, editor.state.doc.lines));
    editor.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: "center" }),
    });
    if (focusLocation) editor.focus();
  }, [location.line, navigation, focusLocation]);
  useEffect(() => {
    if (searchRequest && view.current) openSearchPanel(view.current);
  }, [searchRequest]);
  return <div ref={host} className="h-full min-h-0 min-w-0 overflow-hidden" />;
}
