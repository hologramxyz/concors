import {
  MAX_ANSWERED,
  type AgentAnswered,
  type AgentInfo,
  type AgentQuestion,
  type AnswerSurface,
} from "@concors/protocol";

/**
 * The chat's answered requests with this one added, newest last. It records the decision and where
 * it was given, never the words of an answer. A request answered twice keeps its first answer: the
 * second is refused before it reaches here, and a retry of the first must not change its place.
 */
export function answeredWith(
  info: Pick<AgentInfo, "answered">,
  id: string,
  op: { surface?: AnswerSurface | undefined },
  label: string | undefined,
  decision: AgentAnswered["decision"],
  at = new Date().toISOString(),
): AgentAnswered[] {
  const earlier = info.answered ?? [];
  if (earlier.some((a) => a.id === id)) return earlier;
  return [
    ...earlier,
    {
      id,
      at,
      ...(decision ? { decision } : {}),
      ...(label ? { label: label.slice(0, 100) } : {}),
      ...(op.surface ? { surface: op.surface } : {}),
    },
  ].slice(-MAX_ANSWERED);
}

/** Validate before resolving a native request; a malformed response must keep the form open. */
export function questionAnswers(
  questions: AgentQuestion[],
  answers: Record<string, string[]> = {},
) {
  if (Object.keys(answers).some((id) => !questions.some((q) => q.id === id)))
    throw new Error("An answer refers to an unknown question");
  return Object.fromEntries(
    questions.map((q) => {
      const values = (answers[q.id] ?? []).map((value) => (q.multiline ? value : value.trim()));
      if (values.some((value) => !value.trim()) && !(q.multiline && q.required === false))
        throw new Error("Enter an answer or leave the optional question blank");
      if (q.required !== false && !values.length) throw new Error("Answer each required question");
      if (!q.multiSelect && values.length > 1)
        throw new Error("Choose one answer for this question");
      if (new Set(values).size !== values.length) throw new Error("Choose each answer only once");
      if (
        q.options?.length &&
        q.allowOther === false &&
        values.some((value) => !(q.options ?? []).some((option) => option.label === value))
      )
        throw new Error("Choose one of the available answers");
      return [q.id, { answers: values }];
    }),
  );
}
