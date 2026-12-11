import { approvalParts, leadPreview } from "./approval-summary";
import { approvalDetails, reviewView, type ApprovalView } from "./approval-details";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronRight, MessageCircleQuestionMark, ShieldAlert } from "lucide-react";
import { Collapse } from "./collapse";
import { OverlayScroll } from "./overlay-scrollbar";
import type { AgentItem, AgentPending } from "@concors/protocol";
import { AgentMarkdown } from "./markdown";
import { Button } from "@/components/ui/button";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { useShortPath } from "./short-path";
import { withoutRecommended } from "./choice-label";
import { Kbd } from "@/components/ui/kbd";
export function PendingInput({
  pending,
  item,
  disabled,
  reveal = false,
  embeddedQuestion = false,
  embeddedTitle,
  embeddedActions,
  frameless = false,
  plain = false,
  asker,
  recommended,
  suggested,
  onRespond,
}: {
  pending: AgentPending;
  /** The timeline item the request is about, which holds a Codex file change's diff. */
  item?: AgentItem | undefined;
  disabled: boolean;
  /** Scroll the request fully into view when it appears: the reader is at the chat's bottom. */
  reveal?: boolean;
  embeddedQuestion?: boolean;
  /**
   * The title the card around an embedded question already shows. A question with the same words
   * leaves them to that title, kept for screen readers as its answers' name.
   */
  embeddedTitle?: string | undefined;
  /**
   * Where an embedded question's buttons go, in the row of actions of the card around it, instead
   * of a footer of its own. They still submit its form.
   */
  embeddedActions?: HTMLElement | null | undefined;
  /**
   * An embedded question laid straight onto the card around it, with no border, fill or padding of
   * its own: an open Overview row's.
   */
  frameless?: boolean;
  /**
   * An embedded question in the Needs you dialog: no frame, no group header, its choices plain rows
   * each with a letter key, and "Something else" the last row, which opens an answer box under them
   * once chosen; a question with no choices has the answer box alone. Up and Down move the choice,
   * a letter picks one, Enter confirms; its button is "Confirm".
   */
  plain?: boolean;
  /**
   * Who asks, in the Supervisor's own chat: its question reads "Supervisor needs your input", never
   * the name of the provider it runs on.
   */
  asker?: string | undefined;
  /** The Supervisor's pick among an embedded question's choices, marked "Recommended". */
  recommended?: string | undefined;
  /**
   * The Supervisor's suggested answer, offered in the dialog's answer box as the main composer
   * offers its suggestion: as the empty box's placeholder with the Tab key beside it, which fills
   * it in. It is never typed for the person.
   */
  suggested?: string | undefined;
  onRespond: (value: {
    decision?: "accept" | "decline" | "cancel";
    actionId?: string;
    answers?: Record<string, string[]>;
  }) => Promise<void>;
}) {
  const [given, setAnswers] = useState<Record<string, string[]>>({});
  // As plain rows, the choice marked "Recommended" counts as chosen until the person chooses, so it
  // can be confirmed at once: also when the pick is written after the dialog opened.
  const [chose, setChose] = useState(false);
  const first = pending.questions[0];
  const answers =
    plain &&
    !chose &&
    first &&
    !first.defaultValue &&
    !!recommended &&
    first.options?.some((option) => option.label === recommended)
      ? { ...given, [first.id]: [recommended] }
      : given;
  const [other, setOther] = useState<Record<string, string>>(() =>
    Object.fromEntries(pending.questions.map((q) => [q.id, q.defaultValue ?? ""])),
  );
  // As plain rows, which questions' "Something else" row is chosen, its answer box open: one with
  // words already.
  const [otherOpen, setOtherOpen] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(pending.questions.map((q) => [q.id, !!q.defaultValue])),
  );
  const [otherFocus, setOtherFocus] = useState(false);
  // As plain rows, the answer boxes showing: a question with no choices, or "Something else" chosen.
  // The Supervisor's suggestion is offered in the first of them that is not secret.
  const boxShown = (q: AgentPending["questions"][number]) =>
    plain && !q.isSecret && (!q.options?.length || !!otherOpen[q.id]);
  const offeredIn = suggested ? pending.questions.find(boxShown)?.id : undefined;
  const hintId = useId();
  const heading =
    asker && pending.kind === "questions" ? `${asker} needs your input` : pending.title;
  const label = (decision: "accept" | "decline" | "cancel") =>
    pending.decisionLabels?.[decision] ??
    (decision === "accept" ? "Allow once" : decision === "decline" ? "Dismiss" : "Cancel turn");
  const Icon = pending.kind === "approval" ? ShieldAlert : MessageCircleQuestionMark;
  // A lone question needs no "Question 1" label; several are numbered so answers can be matched.
  const numbered = pending.questions.length > 1;
  const { lead, grants, tool, target, path } = approvalParts(pending);
  const short = useShortPath();
  const review = useMemo(() => approvalDetails(pending, item), [pending, item]);
  // Whether the header had to cut its text short, measured again as the card or the text changes.
  const [clipped, setClipped] = useState(false);
  const measure = useCallback((text: HTMLElement | null) => {
    if (!text) return;
    const check = () =>
      setClipped(
        text.scrollHeight > text.clientHeight + 1 || text.scrollWidth > text.clientWidth + 1,
      );
    check();
    const observer = new ResizeObserver(check);
    observer.observe(text);
    return () => observer.disconnect();
  }, []);
  // What the header shows whole, the details leave out; with nothing else to add there are none.
  const view = reviewView(review, !!review?.repeats && !clipped);
  const reviewable = !!view;
  const command = review?.view.kind === "command" ? review.view.command?.trim() : undefined;
  // With neither a plan nor details, the header sits straight on the answers, as evenly spaced.
  const body = pending.plan !== undefined || reviewable;
  const section = useRef<HTMLElement>(null);
  const formId = useId();
  // Only when it appears: a reader who scrolled away keeps their place.
  const [revealOnce] = useState(reveal);
  useEffect(() => {
    if (!revealOnce) return;
    const frame = requestAnimationFrame(() => section.current && revealIn(section.current));
    return () => cancelAnimationFrame(frame);
  }, [revealOnce]);
  // A question's answers, which name its form so they submit it from outside it too. A card it is
  // embedded in offers only the answer itself; the chat keeps dismissing and cancelling.
  const otherButtons = pending.decisions
    .filter((d) => d !== "accept")
    .map((decision) => (
      <Button
        key={decision}
        type="button"
        form={formId}
        variant="ghost"
        disabled={disabled}
        onClick={() => void onRespond({ decision })}
      >
        {label(decision)}
      </Button>
    ));
  // Laid straight onto an Overview row or a Supervisor update: their two text sizes, and the small
  // outline answer every answer there is.
  // Embedded on an Overview card or in the Needs you dialog, the body size those use.
  const textSize = frameless || embeddedQuestion ? "text-ui" : "text-sm";
  // An answer box that shows is answered only with words in it: an empty one leaves Confirm off.
  const unanswered = pending.questions.some(
    (q) =>
      (q.required !== false && !answers[q.id]?.length && !other[q.id]?.trim()) ||
      (boxShown(q) && !other[q.id]?.trim()),
  );
  const submitButton = (
    <Button
      {...(frameless ? { size: "xs" as const, variant: "outline" as const } : {})}
      type="submit"
      form={formId}
      disabled={disabled || unanswered}
    >
      {pending.elicitation?.url
        ? "Authentication completed"
        : plain
          ? "Confirm"
          : pending.questions.length > 1
            ? "Submit answers"
            : pending.questions.length
              ? "Submit answer"
              : "Continue"}
    </Button>
  );
  // As plain rows: a letter picks its row anywhere in the dialog but a text field, and Up and Down
  // move the choice from outside the rows too (focus starts on the dialog's own buttons).
  useEffect(() => {
    if (!plain || pending.kind !== "questions") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const root = section.current;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const dialog = root?.closest<HTMLElement>('[role="dialog"]') ?? root;
      // Focus can fall to the page itself when the button it was on goes (an answered item).
      if (!root || !dialog || !target || !(dialog.contains(target) || target === document.body))
        return;
      if (target.closest("input, textarea, select, [contenteditable='true']")) return;
      const groups = Array.from(root.querySelectorAll<HTMLElement>("[data-plain-choices]"));
      const group = groups.find((element) => element.contains(target)) ?? groups[0];
      if (!group) return;
      const rows = Array.from(group.querySelectorAll<HTMLElement>("[data-choice-row]"));
      if (/^[a-z]$/i.test(event.key)) {
        const row = rows[event.key.toLowerCase().charCodeAt(0) - 97];
        if (!row) return;
        event.preventDefault();
        pickRow(row);
      } else if (
        (event.key === "ArrowDown" || event.key === "ArrowUp") &&
        !group.contains(target)
      ) {
        event.preventDefault();
        const at = rows.findIndex((row) => row.getAttribute("aria-checked") === "true");
        const next =
          at < 0
            ? event.key === "ArrowDown"
              ? rows[0]
              : rows.at(-1)
            : rows[(at + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length];
        if (next) pickRow(next);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [plain, pending.kind]);
  return (
    <section
      ref={section}
      aria-label={heading}
      // Sits below the timeline, outside its selectable area: what it asks is worth copying too.
      data-pending-input
      // An approval stays whole above the composer, its answers always in view: it is capped to
      // the room the chat can give it, and its details scroll inside it, never the dock around it.
      className={`selectable min-w-0 overflow-hidden ${frameless || plain ? "" : "rounded-xl border bg-card shadow-sm"} ${pending.kind === "approval" ? "flex max-h-[max(calc(100cqh-12rem),12rem)] flex-col" : ""}`}
    >
      <header
        hidden={embeddedQuestion}
        className={`${embeddedQuestion ? "hidden" : "flex"} shrink-0 items-start gap-2.5 px-4 pt-3.5 ${pending.kind === "approval" && !body ? "pb-3.5" : ""}`}
      >
        <span className="mt-px flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Icon className="size-3.5" aria-hidden />
        </span>
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-[length:var(--text-ui)] leading-6 font-medium">{heading}</h3>
          {target ? (
            // The tool and what it acts on sit side by side, set apart by space and ink, as a
            // step row's verb and target are.
            <p className="flex min-w-0 gap-1.5 text-xs text-muted-foreground">
              {tool && <span className="shrink-0">{tool}</span>}
              <span ref={measure} className="min-w-0 truncate text-foreground" title={target}>
                {path ? short(target) : target}
              </span>
            </p>
          ) : (
            lead && (
              <>
                {/* What Claude Code says a command is for, in words above it. */}
                {review?.description && (
                  <p className="text-xs break-words text-muted-foreground">{review.description}</p>
                )}
                <p
                  ref={pending.kind === "approval" ? measure : undefined}
                  className={`text-xs break-words whitespace-pre-wrap text-muted-foreground ${pending.kind === "approval" ? "line-clamp-3" : ""}`}
                >
                  {pending.kind === "approval" ? (
                    <LeadText text={leadPreview(lead)} command={command} />
                  ) : (
                    lead
                  )}
                </p>
              </>
            )
          )}
          {grants.map((grant) => (
            <p key={grant} className="text-xs break-words text-muted-foreground">
              {grant}
            </p>
          ))}
        </div>
      </header>
      {pending.kind === "approval" ? (
        <>
          {body && (
            <div className="flex min-h-0 flex-col gap-3 px-4 pt-3 pb-4">
              {pending.plan && (
                <div className="chat-markdown chat-scroll max-h-80 min-h-0 overflow-auto rounded-lg border bg-background px-3 py-2 text-sm">
                  <AgentMarkdown>{pending.plan}</AgentMarkdown>
                </div>
              )}
              {view && <ApprovalReview view={view} />}
            </div>
          )}
          <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t bg-muted/50 px-4 py-2.5">
            {(pending.actions
              ? pending.actions.map((action) => ({
                  key: action.id,
                  label: action.label,
                  decision: action.decision,
                  actionId: action.id,
                }))
              : pending.decisions.map((decision) => ({
                  key: decision,
                  label: label(decision),
                  decision,
                  actionId: undefined,
                }))
            ).map((choice, index, choices) => (
              <Button
                key={choice.key}
                variant={
                  choices.findIndex((c) => c.decision === "accept") === index
                    ? "default"
                    : "outline"
                }
                disabled={disabled}
                onClick={() =>
                  void onRespond({
                    decision: choice.decision,
                    ...(choice.actionId ? { actionId: choice.actionId } : {}),
                  })
                }
              >
                {choice.label}
              </Button>
            ))}
          </footer>
        </>
      ) : (
        <form
          id={formId}
          onSubmit={(e) => {
            e.preventDefault();
            void onRespond({
              answers: Object.fromEntries(
                pending.questions.map((q) => [
                  q.id,
                  [
                    ...(answers[q.id] ?? []),
                    ...(q.multiline && other[q.id]
                      ? [other[q.id] ?? ""]
                      : other[q.id]?.trim()
                        ? [(other[q.id] ?? "").trim()]
                        : []),
                  ],
                ]),
              ),
            });
          }}
        >
          <div
            className={plain ? "space-y-4" : frameless ? "space-y-5" : "space-y-5 px-4 pt-3 pb-4"}
          >
            {pending.elicitation?.url && (
              <a
                href={pending.elicitation.url}
                target="_blank"
                rel="noreferrer"
                className={`block ${plain ? "text-ui" : "text-sm"} break-all underline`}
              >
                Open the server’s authentication page
              </a>
            )}
            {pending.questions.map((q, questionIndex) => {
              const changeText = (value: string) => {
                setOther((current) => ({ ...current, [q.id]: value }));
                if (!q.multiSelect) setAnswers((current) => ({ ...current, [q.id]: [] }));
              };
              const field = {
                "aria-label": q.options?.length ? `Other answer: ${q.question}` : q.question,
                value: other[q.id] ?? "",
                placeholder:
                  q.placeholder ?? (q.options?.length ? "Something else…" : "Type your answer…"),
                required: q.required !== false && !answers[q.id]?.length,
                disabled,
                className: `w-full min-w-0 rounded-lg ${plain ? "bg-muted" : "border bg-background"} px-3 py-2 ${textSize} outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 disabled:opacity-50`,
                maxLength: 16000,
              };
              // Codex labels its questions "Question N" itself; that only repeats the numbering.
              const header =
                q.header && !/^Question \d+$/.test(q.header)
                  ? q.header
                  : numbered
                    ? `Question ${questionIndex + 1} of ${pending.questions.length}`
                    : undefined;
              return (
                <fieldset
                  key={q.id}
                  // As plain rows the first question is the title already: its choices start the
                  // block, with no space for its unseen legend.
                  className={`min-w-0 ${plain ? (questionIndex === 0 ? "" : "space-y-2") : "space-y-2.5"}`}
                >
                  <legend className="w-full">
                    {header && !plain && (
                      <span
                        className={`mb-1 block ${frameless ? "text-xs" : "text-[11px]"} font-medium tracking-wide text-muted-foreground uppercase`}
                      >
                        {header}
                      </span>
                    )}
                    <span
                      className={`block ${textSize} leading-snug font-medium break-words text-foreground`}
                    >
                      {/* Said by the card's title already: its first question, as plain rows. */}
                      {embeddedQuestion &&
                      (plain
                        ? questionIndex === 0
                        : q.question.trim() === embeddedTitle?.trim()) ? (
                        <span className="sr-only">{q.question}</span>
                      ) : (
                        q.question
                      )}
                      {q.required === false && (
                        <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                          Optional
                        </span>
                      )}
                    </span>
                  </legend>
                  {q.multiSelect && !!q.options?.length && (
                    <p className="text-xs text-muted-foreground">Choose all that apply.</p>
                  )}
                  {plain && !!q.options?.length ? (
                    <PlainChoices
                      question={q}
                      chosen={answers[q.id] ?? []}
                      otherOpen={!!otherOpen[q.id]}
                      field={field}
                      recommended={recommended}
                      disabled={disabled}
                      ready={!disabled && !unanswered}
                      onChoose={(label) => {
                        // From what shows, the recommended choice included.
                        setChose(true);
                        const shown = answers[q.id] ?? [];
                        setAnswers({
                          ...answers,
                          [q.id]: q.multiSelect
                            ? shown.includes(label)
                              ? shown.filter((v) => v !== label)
                              : [...shown, label]
                            : [label],
                        });
                        if (!q.multiSelect) {
                          setOther((current) => ({ ...current, [q.id]: "" }));
                          setOtherOpen((current) => ({ ...current, [q.id]: false }));
                        }
                      }}
                      onOther={(clicked) => {
                        setChose(true);
                        setOtherFocus(clicked);
                        setOtherOpen((current) => ({ ...current, [q.id]: true }));
                        setAnswers(q.multiSelect ? answers : { ...answers, [q.id]: [] });
                      }}
                      onOtherText={changeText}
                    />
                  ) : (
                    !!q.options?.length && (
                      <div
                        role={q.multiSelect ? "group" : "radiogroup"}
                        aria-label={q.question}
                        className="space-y-1.5"
                      >
                        {q.options.map((option, optionIndex) => {
                          const selected = answers[q.id]?.includes(option.label) ?? false;
                          return (
                            <button
                              type="button"
                              role={q.multiSelect ? "checkbox" : "radio"}
                              aria-checked={selected}
                              tabIndex={
                                q.multiSelect ||
                                selected ||
                                (!answers[q.id]?.length && optionIndex === 0)
                                  ? 0
                                  : -1
                              }
                              onKeyDown={(event) => {
                                if (
                                  q.multiSelect ||
                                  ![
                                    "ArrowDown",
                                    "ArrowRight",
                                    "ArrowUp",
                                    "ArrowLeft",
                                    "Home",
                                    "End",
                                  ].includes(event.key)
                                )
                                  return;
                                event.preventDefault();
                                const choices = Array.from(
                                  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                                    '[role="radio"]',
                                  ) ?? [],
                                );
                                const index =
                                  event.key === "Home"
                                    ? 0
                                    : event.key === "End"
                                      ? choices.length - 1
                                      : (optionIndex +
                                          (["ArrowDown", "ArrowRight"].includes(event.key)
                                            ? 1
                                            : -1) +
                                          choices.length) %
                                        choices.length;
                                choices[index]?.focus();
                                choices[index]?.click();
                              }}
                              key={option.label}
                              className={`group/option flex w-full min-w-0 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 disabled:pointer-events-none disabled:opacity-50 ${selected ? "border-foreground/50 bg-muted" : "bg-background hover:bg-muted/70"}`}
                              disabled={disabled}
                              onClick={() => {
                                setAnswers((current) => ({
                                  ...current,
                                  [q.id]: q.multiSelect
                                    ? selected
                                      ? (current[q.id] ?? []).filter((v) => v !== option.label)
                                      : [...(current[q.id] ?? []), option.label]
                                    : [option.label],
                                }));
                                if (!q.multiSelect)
                                  setOther((current) => ({ ...current, [q.id]: "" }));
                              }}
                            >
                              <span
                                aria-hidden
                                className={`mt-[3px] flex size-[14px] shrink-0 items-center justify-center border transition-colors ${q.multiSelect ? "rounded-[4px]" : "rounded-full"} ${selected ? "border-foreground bg-foreground text-background" : "border-muted-foreground/50"}`}
                              >
                                {selected &&
                                  (q.multiSelect ? (
                                    <Check className="size-[10px]" strokeWidth={3.5} />
                                  ) : (
                                    <span className="size-[6px] rounded-full bg-background" />
                                  ))}
                              </span>
                              <span className="min-w-0">
                                <span className={`block ${textSize} break-words text-foreground`}>
                                  {/* Marked "Recommended" here, its own "(Recommended)" goes. */}
                                  {embeddedQuestion && recommended === option.label
                                    ? withoutRecommended(option.label)
                                    : option.label}
                                  {embeddedQuestion && recommended === option.label && (
                                    <span
                                      data-recommended=""
                                      className="ml-1.5 text-xs text-muted-foreground"
                                    >
                                      Recommended
                                    </span>
                                  )}
                                </span>
                                {option.description && (
                                  <span className="mt-0.5 block text-xs break-words text-muted-foreground">
                                    {option.description}
                                  </span>
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )
                  )}
                  {plain && !q.isSecret
                    ? // The answer box: under the choices once "Something else" is chosen, or alone
                      // for a question with no choices. Enter sends it; Shift+Enter starts a line.
                      (!q.options?.length || otherOpen[q.id]) &&
                      (() => {
                        // The Supervisor's suggestion, while the box is empty: the main composer's
                        // look, its words as the placeholder and Tab beside them to fill them in.
                        const hint = offeredIn === q.id && !other[q.id] ? suggested : undefined;
                        return (
                          <div className={`relative ${q.options?.length ? "mt-2" : ""}`}>
                            <textarea
                              {...field}
                              data-answer-box=""
                              data-suggestion={hint}
                              placeholder={hint ?? field.placeholder}
                              aria-describedby={hint ? hintId : undefined}
                              rows={q.multiline ? 3 : 2}
                              // Opened by a click on "Something else": focused to type in. Chosen
                              // from the keyboard, focus stays on the rows, so Up and Down still move.
                              autoFocus={!!q.options?.length && otherFocus}
                              className={`${field.className} block max-h-64 resize-y ${hint ? "pr-12" : ""}`}
                              onChange={(e) => changeText(e.target.value)}
                              onKeyDown={(event) => {
                                const box = event.currentTarget;
                                // Tab in the empty box fills in the suggestion, the caret at its
                                // end; with words in it, or with Shift, Tab moves focus as ever.
                                if (
                                  hint &&
                                  event.key === "Tab" &&
                                  !event.shiftKey &&
                                  !event.altKey &&
                                  !event.metaKey &&
                                  !event.ctrlKey &&
                                  !event.nativeEvent.isComposing
                                ) {
                                  event.preventDefault();
                                  changeText(hint);
                                  requestAnimationFrame(() =>
                                    box.setSelectionRange(hint.length, hint.length),
                                  );
                                  return;
                                }
                                if (
                                  event.key !== "Enter" ||
                                  event.shiftKey ||
                                  event.nativeEvent.isComposing
                                )
                                  return;
                                event.preventDefault();
                                if (!disabled && !unanswered) box.form?.requestSubmit();
                              }}
                            />
                            {hint && (
                              <Kbd
                                id={hintId}
                                data-suggestion-key=""
                                className="absolute top-2 right-2"
                              >
                                Tab
                              </Kbd>
                            )}
                          </div>
                        );
                      })()
                    : (plain ? !q.options?.length : q.allowOther !== false || !q.options?.length) &&
                      (q.multiline && !q.isSecret ? (
                        <textarea
                          {...field}
                          rows={3}
                          className={`${field.className} max-h-64 resize-y`}
                          onChange={(e) => changeText(e.target.value)}
                        />
                      ) : (
                        <input
                          {...field}
                          type={q.isSecret ? "password" : "text"}
                          onChange={(e) => changeText(e.target.value)}
                        />
                      ))}
                </fieldset>
              );
            })}
          </div>
          {embeddedQuestion && embeddedActions !== undefined ? (
            embeddedActions && createPortal(submitButton, embeddedActions)
          ) : (
            <footer className="flex flex-wrap justify-end gap-2 border-t bg-muted/50 px-4 py-2.5">
              {otherButtons}
              {submitButton}
            </footer>
          )}
        </form>
      )}
    </section>
  );
}

/** A row's letter key: A for the first, B for the next. */
const letterOf = (index: number) => String.fromCharCode(65 + index);

/** Picks a plain row, as a click on it would, and puts focus on it (or on its text field). */
function pickRow(row: HTMLElement) {
  if (row instanceof HTMLButtonElement) {
    row.click();
    row.focus();
  } else row.querySelector("input")?.focus();
}

/**
 * A question's choices in the Needs you dialog, as plain rows: a small letter key, the label, the
 * Supervisor's pick marked "Recommended", and a choice's description muted under its label, on
 * as many lines as it needs. The chosen row keeps a quiet fill and its letter key is the marker, in the primary colour
 * at full contrast; nothing is drawn as a line. "Something else" is the last row,
 * with its own letter; chosen, the answer box opens under the rows (a secret answer is typed in
 * the row itself). Up and Down move the choice and
 * Enter confirms it.
 */
function PlainChoices({
  question: q,
  chosen,
  otherOpen,
  field,
  recommended,
  disabled,
  ready,
  onChoose,
  onOther,
  onOtherText,
}: {
  question: AgentPending["questions"][number];
  chosen: string[];
  otherOpen: boolean;
  /** The text field's own props, as the framed question gives its field. */
  field: React.InputHTMLAttributes<HTMLInputElement>;
  recommended: string | undefined;
  disabled: boolean;
  /** Whether Enter may confirm now: every required question has an answer. */
  ready: boolean;
  onChoose: (label: string) => void;
  /** "Something else" chosen: by a click (true), or from the keyboard. */
  onOther: (clicked: boolean) => void;
  onOtherText: (value: string) => void;
}) {
  const options = q.options ?? [];
  const row =
    "flex w-full min-w-0 items-start gap-2 rounded-lg p-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/25 disabled:pointer-events-none disabled:opacity-50";
  const key = (index: number, selected: boolean) => (
    <span
      aria-hidden
      className={`flex size-[18px] shrink-0 items-center justify-center rounded text-xs tabular-nums transition-colors ${selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
    >
      {letterOf(index)}
    </span>
  );
  return (
    <div
      role={q.multiSelect ? "group" : "radiogroup"}
      aria-label={q.question}
      data-plain-choices=""
      className="flex flex-col gap-2"
      onKeyDown={(event) => {
        const target = event.target as HTMLElement;
        if (event.key === "Enter" && target.matches('[role="radio"], [role="checkbox"]')) {
          // Enter confirms the choice; the row was chosen as focus came to it.
          event.preventDefault();
          if (ready) target.closest("form")?.requestSubmit();
          return;
        }
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        const rows = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>("[data-choice-row]"),
        );
        const at = rows.findIndex((element) => element.contains(target));
        const next = rows[(at + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length];
        if (!next) return;
        if (q.multiSelect) next.focus();
        else pickRow(next);
      }}
    >
      {options.map((option, index) => {
        const selected = chosen.includes(option.label);
        return (
          <button
            key={option.label}
            type="button"
            role={q.multiSelect ? "checkbox" : "radio"}
            aria-checked={selected}
            data-choice-row=""
            tabIndex={q.multiSelect || selected || (!chosen.length && index === 0) ? 0 : -1}
            disabled={disabled}
            className={`${row} ${selected ? "bg-muted" : "hover:bg-muted/60"}`}
            onClick={() => onChoose(option.label)}
          >
            {key(index, selected)}
            <span className="min-w-0 flex-1">
              <span className="block text-ui font-medium break-words text-foreground">
                {recommended === option.label ? withoutRecommended(option.label) : option.label}
                {recommended === option.label && (
                  <span
                    data-recommended=""
                    className="ml-1.5 text-xs font-normal text-muted-foreground"
                  >
                    Recommended
                  </span>
                )}
              </span>
              {option.description && (
                <span className="block text-xs break-words text-muted-foreground">
                  {option.description}
                </span>
              )}
            </span>
          </button>
        );
      })}
      {q.allowOther !== false &&
        // A secret answer is typed in the row itself; any other opens the answer box under them.
        (otherOpen && q.isSecret ? (
          <div data-choice-row="" data-other-row="" className={`${row} items-center bg-muted`}>
            {key(options.length, true)}
            <input
              {...field}
              type={q.isSecret ? "password" : "text"}
              // Chosen, the row is the field, focused to type in.
              autoFocus
              placeholder="Something else"
              className="min-w-0 flex-1 bg-transparent text-ui outline-none placeholder:text-muted-foreground disabled:opacity-50"
              onChange={(event) => onOtherText(event.target.value)}
            />
          </div>
        ) : (
          <button
            type="button"
            role={q.multiSelect ? "checkbox" : "radio"}
            aria-checked={otherOpen}
            data-choice-row=""
            data-other-row={otherOpen ? "" : undefined}
            tabIndex={q.multiSelect || otherOpen ? 0 : -1}
            disabled={disabled}
            className={`${row} ${otherOpen ? "bg-muted" : "hover:bg-muted/60"}`}
            onClick={(event) => onOther(event.detail > 0)}
          >
            {key(options.length, otherOpen)}
            <span className="min-w-0 flex-1 text-ui font-medium text-foreground">
              Something else
            </span>
          </button>
        ))}
    </div>
  );
}

/**
 * Scrolls the chat timeline so all of the request shows, its answers first when it is taller than
 * the room. Only the timeline: above the composer the request already sits in view, and the page
 * has one scroller.
 */
function revealIn(element: HTMLElement) {
  const timeline = element.closest<HTMLElement>('[role="log"]');
  if (!timeline) return;
  const box = element.getBoundingClientRect();
  const view = timeline.getBoundingClientRect();
  if (box.bottom > view.bottom) timeline.scrollTop += box.bottom - view.bottom;
  else if (box.top < view.top) timeline.scrollTop -= view.top - box.top;
}

/**
 * A command as the card leads with it: in the monospace commands have elsewhere, and any reason
 * after it in the card's own font. A command cut short by the preview is monospace up to the cut.
 */
function LeadText({ text, command }: { text: string; command: string | undefined }) {
  if (!command) return <>{text}</>;
  if (text.startsWith(command))
    return (
      <>
        <span className="font-mono">{command}</span>
        {text.slice(command.length)}
      </>
    );
  return command.startsWith(text.replace(/ …$/, "")) ? (
    <span className="font-mono">{text}</span>
  ) : (
    <>{text}</>
  );
}

/**
 * "Review request details" (or the label it is given), closed at first, and the details it opens
 * (see `ApprovalDetailsView`). The approval card and the Supervisor chat's pending block both use it,
 * and the Needs you dialog, as "Details", for a failure's raw error.
 * In a short pane the details give up their height first; only they scroll.
 */
export function ApprovalReview({
  view,
  label = "Review request details",
  children,
}: {
  view?: ApprovalView;
  label?: string;
  /** What it shows in place of one view's box: several, as the Needs you dialog's details. */
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="mobile-hit-area flex shrink-0 items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
      >
        <ChevronRight
          aria-hidden
          className={`size-3 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
        />
        {label}
      </button>
      <Collapse open={open} className="min-h-0 shrink">
        <div className="flex min-h-0 flex-col">
          {children ?? (view && <ApprovalDetailsView view={view} />)}
        </div>
      </Collapse>
    </>
  );
}

/**
 * An approval's details, in the panel that scrolls inside the card: the file a write would make or
 * the change an edit would make, as the chat draws them, with its whole path; a command in full
 * when the card cut it short, then where it runs, how long it may take and what it reaches, when
 * the request says. See `approvalDetails` and `reviewView`.
 */
export function ApprovalDetailsView({
  view,
  prose = false,
  short,
}: {
  view: ApprovalView;
  /** Plain text that is sentences, not code: the same box, in the text's own font. */
  prose?: boolean;
  /** A path as shown, when shorter than in full; the full one is then the line's tooltip. */
  short?: ((path: string) => string) | undefined;
}) {
  const pathLine = (full: string, className: string, before = "") => {
    const shown = short?.(full) ?? full;
    const line = (
      <p className={className}>
        {before}
        {shown}
      </p>
    );
    return shown === full ? (
      line
    ) : (
      <SidebarTooltip place="above" content={full}>
        {line}
      </SidebarTooltip>
    );
  };
  return (
    <OverlayScroll className="chat-scroll max-h-40 min-h-0 overflow-auto rounded-lg border bg-background px-3 py-2 text-xs">
      {view.kind === "write" ? (
        <>
          {pathLine(view.path, "mb-2 font-mono break-words text-muted-foreground")}
          <DiffLines diff={view.diff} />
        </>
      ) : view.kind === "edit" ? (
        <div className="space-y-3">
          {view.files.map((file) => (
            <div key={file.path}>
              {pathLine(file.path, "mb-2 font-mono break-words text-muted-foreground")}
              <DiffLines diff={file.diff} />
            </div>
          ))}
        </div>
      ) : view.kind === "command" ? (
        <div className="space-y-2">
          {view.command && (
            <pre className="font-mono break-words whitespace-pre-wrap">{view.command}</pre>
          )}
          {view.folder && pathLine(view.folder, "break-words text-muted-foreground", "Runs in ")}
          {[view.timeout, view.network && `Connects to ${view.network}`]
            .filter(Boolean)
            .map((line) => (
              <p key={line} className="break-words text-muted-foreground">
                {line}
              </p>
            ))}
        </div>
      ) : (
        <pre className={`${prose ? "font-sans" : "font-mono"} break-words whitespace-pre-wrap`}>
          {view.text}
        </pre>
      )}
    </OverlayScroll>
  );
}

/**
 * A file's diff, a line each, added lines green and removed ones red. A created file is all added
 * lines, so it reads the same way. An approval card shows a change it asks about with it too.
 */
export function DiffLines({ diff }: { diff: string }) {
  return (
    <pre className="overflow-x-auto font-mono">
      {diff.split("\n").map((line, i) => (
        <div
          key={i}
          className={
            line.startsWith("+")
              ? "bg-emerald-500/10 text-emerald-600"
              : line.startsWith("-")
                ? "bg-red-500/10 text-red-500"
                : ""
          }
        >
          {line || " "}
        </div>
      ))}
    </pre>
  );
}
