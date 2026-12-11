import { useSyncExternalStore } from "react";

/**
 * What the person typed in the Needs you popup's answer box, kept on this computer so the
 * Supervisor's chat shows it as the person's own message, where they sent it. The answer itself
 * goes to the chat that asked; the Supervisor's conversation never holds it.
 */
export interface SentAnswer {
  id: string;
  text: string;
  at: string;
}

const KEY = "concors.supervisor-sent-answers";
/** Enough for any conversation still on screen; older ones fall off. */
const KEEP = 40;

const listeners = new Set<() => void>();
let answers: readonly SentAnswer[] = read();

function read(): readonly SentAnswer[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved)
      ? saved.filter(
          (entry): entry is SentAnswer =>
            typeof entry?.id === "string" &&
            typeof entry?.text === "string" &&
            typeof entry?.at === "string",
        )
      : [];
  } catch {
    return [];
  }
}

export function rememberSentAnswer(text: string, at = new Date().toISOString()) {
  const trimmed = text.trim();
  if (!trimmed) return;
  answers = [...answers, { id: crypto.randomUUID(), text: trimmed, at }].slice(-KEEP);
  try {
    localStorage.setItem(KEY, JSON.stringify(answers));
  } catch {
    // Not kept past this session: the message still shows until the app closes.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSentAnswers(): readonly SentAnswer[] {
  return useSyncExternalStore(
    subscribe,
    () => answers,
    () => answers,
  );
}

/**
 * The words typed in a question's answer box: an answer that is none of its choices. A secret one
 * is never shown.
 */
export function typedAnswer(
  questions: readonly {
    id: string;
    isSecret?: boolean | undefined;
    options?: readonly { label: string }[] | null | undefined;
  }[],
  given: Record<string, readonly string[]> | undefined,
) {
  return questions
    .filter((question) => !question.isSecret)
    .flatMap((question) => {
      const labels = new Set((question.options ?? []).map((option) => option.label));
      return (given?.[question.id] ?? []).filter((answer) => answer.trim() && !labels.has(answer));
    })
    .join("\n");
}
