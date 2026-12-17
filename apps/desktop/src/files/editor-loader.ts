import { useEffect, useState } from "react";
import type * as CodeEditorModule from "./code-editor";

type LoadedEditor = typeof CodeEditorModule;
let loaded: LoadedEditor | undefined;
let pending: Promise<LoadedEditor> | undefined;

function loadCodeEditor() {
  return (pending ??= import("./code-editor").then(
    (module) => (loaded = module),
    (error: unknown) => {
      pending = undefined;
      throw error;
    },
  ));
}

export function preloadCodeEditor() {
  void loadCodeEditor().catch(() => undefined);
}

export function useCodeEditor(enabled: boolean) {
  const [state, setState] = useState<LoadedEditor | { error: unknown }>();
  const result = loaded ?? state;
  useEffect(() => {
    if (!enabled || result) return;
    let active = true;
    void loadCodeEditor().then(
      (result) => {
        if (active) setState(result);
      },
      (error: unknown) => {
        if (active) setState({ error });
      },
    );
    return () => {
      active = false;
    };
  }, [enabled, result]);
  // The source fallback is already usable; Suspense can delay replacing it even
  // when the editor was preloaded.
  if (result && "default" in result) return result;
  if (enabled && result) throw result.error;
  return undefined;
}
