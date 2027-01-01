import { fieldEdge } from "@/components/ui/field";
import { approvalParts, leadPreview } from "./approval-summary";
import { approvalDetails, reviewView, type ApprovalView } from "./approval-details";
import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { createPortal, flushSync } from "react-dom";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Folder,
  Server,
  MessageCircleQuestionMark,
  ShieldAlert,
  X,
} from "lucide-react";
import { primitive } from "@/design-system/tokens";
import { Collapse } from "@/components/ui/collapse";
import { HIDE_NATIVE_SCROLLBAR, OverlayScroll, OverlayScrollbar } from "./overlay-scrollbar";
import { EDGE_FADE, EdgeFade } from "@/components/ui/edge-fade";
import {
  agentProviderName,
  type AgentInfo,
  type AgentItem,
  type AgentPending,
} from "@concors/protocol";
import { useFleet } from "@/machines/fleet-context";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { useHomePath } from "@/workspace/home-path";
import { AgentMarkdown } from "./markdown";
import { Button } from "@/components/ui/button";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { CompactLayoutContext } from "@/components/compact-layout";
import { useShortPath } from "./short-path";
import { withoutRecommended } from "./choice-label";
import { AnswerBox } from "./answer-box";
import { useTextareaAutosize } from "./use-textarea-autosize";
import { optionCard } from "@/components/ui/option-card";
import { letteredOptionRow, OptionLetter } from "@/components/ui/lettered-option";
type PendingInputProps = Parameters<typeof StackedInput>[0];

/**
 * What an agent asks above the chat's composer, in the Needs you dialog and on a bot's page. The
 * chat asks for `paged`: plain questions then show one at a time (`PagedQuestions`). Approvals,
 * elicitations and secret questions keep the stacked card everywhere, as every other caller does.
 */
export function PendingInput({ paged = false, ...props }: PendingInputProps & { paged?: boolean }) {
  return paged && pageable(props.pending) ? (
    <PagedQuestions
      pending={props.pending}
      disabled={props.disabled}
      reveal={props.reveal ?? false}
      asker={props.asker}
      onRespond={props.onRespond}
    />
  ) : (
    <StackedInput {...props} />
  );
}

/** Questions that page: plain ones, with no sign-in page to open and no secret to type. */
function pageable(pending: AgentPending) {
  return (
    pending.kind === "questions" &&
    !pending.elicitation?.url &&
    pending.questions.length > 0 &&
    !pending.questions.some((q) => q.isSecret)
  );
}

function StackedInput({
  pending,
  chatAgent,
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
  /** Only a chat can resolve its command to a connected machine. */
  chatAgent?: Pick<AgentInfo, "provider" | "providerLabel" | "directory"> | undefined;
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
  const request = review?.view.kind === "command" ? review.view : null;
  const command = request?.command?.trim();
  const commandAgent = command ? chatAgent : undefined;
  const heading =
    commandAgent && pending.title === "Allow command execution?"
      ? `Allow ${commandAgent.providerLabel ?? agentProviderName(commandAgent.provider)} to run this command?`
      : asker && pending.kind === "questions"
        ? `${asker} needs your input`
        : pending.title;
  const view = reviewView(review, !!review?.repeats && !clipped);
  // The chat expands a command in place. Other callers still use the details panel.
  const reviewable = !!view && !commandAgent;
  const actions =
    pending.actions?.map((action) => ({
      key: action.id,
      label: action.label,
      decision: action.decision,
      actionId: action.id,
    })) ??
    pending.decisions.map((decision) => ({
      key: decision,
      label: label(decision),
      decision,
      actionId: undefined,
    }));
  // Keep every provider-defined choice and its payload, with Cancel first and the primary last.
  const primary = actions.find((action) => action.decision === "accept");
  if (commandAgent) {
    const rank = (choice: (typeof actions)[number]) =>
      choice.decision === "cancel" ? 0 : choice === primary ? 2 : 1;
    actions.sort((a, b) => rank(a) - rank(b));
  }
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
      className={`selectable min-w-0 overflow-hidden ${frameless || plain ? "" : commandAgent ? "rounded-ds-lg bg-surface-raised" : "rounded-xl border bg-card shadow-sm"} ${pending.kind === "approval" ? "flex max-h-[max(calc(100cqh-12rem),12rem)] flex-col" : ""}`}
    >
      <header
        hidden={embeddedQuestion}
        className={`${embeddedQuestion ? "hidden" : "flex"} ${commandAgent ? "min-h-0 overflow-y-auto" : "shrink-0"} items-start gap-2.5 px-4 pt-3.5 ${pending.kind === "approval" && !body ? "pb-3.5" : ""}`}
      >
        <span
          className={`mt-px flex size-6 shrink-0 items-center justify-center rounded-full ${commandAgent ? "bg-attention text-on-attention" : "bg-muted text-muted-foreground"}`}
        >
          <Icon className="size-3.5" aria-hidden />
        </span>
        <div className={commandAgent ? "min-w-0 flex-1 space-y-ds-2" : "min-w-0 space-y-0.5"}>
          <h3 className="text-[length:var(--text-ui)] leading-6 font-medium">{heading}</h3>
          {commandAgent && command && request ? (
            <>
              {review?.description && (
                <p className="text-xs break-words text-muted-foreground">{review.description}</p>
              )}
              <CommandPreview key={pending.id} command={command} lead={lead} />
              <CommandLocation folder={request.folder} directory={commandAgent.directory} />
              {request.network && (
                <p className="text-xs wrap-anywhere text-fg-secondary">
                  Connects to {request.network}
                </p>
              )}
              {request.timeout && <p className="text-xs text-fg-secondary">{request.timeout}</p>}
            </>
          ) : target ? (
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
              {reviewable && <ApprovalReview view={view} />}
            </div>
          )}
          <footer
            className={
              commandAgent
                ? "flex shrink-0 flex-wrap justify-end gap-ds-2 px-ds-4 pb-ds-4"
                : "flex shrink-0 flex-wrap justify-end gap-2 border-t bg-muted/50 px-4 py-2.5"
            }
          >
            {actions.map((choice) => (
              <Button
                key={choice.key}
                className={commandAgent && choice.decision === "cancel" ? "mr-auto" : undefined}
                variant={
                  choice === primary
                    ? "default"
                    : commandAgent && choice.decision === "cancel"
                      ? "ghost"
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
                className: `w-full min-w-0 rounded-ds-sm px-3 py-2 ${textSize} outline-none placeholder:text-fg-tertiary ${fieldEdge}`,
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
                              className={`group/option flex w-full min-w-0 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/25 disabled:pointer-events-none disabled:opacity-50 ${selected ? "border-foreground/50 bg-muted" : "bg-background hover:bg-muted/70"}`}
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
                              <ChoiceMark multiple={!!q.multiSelect} selected={selected} />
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
                                      {" Recommended"}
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
                            <AnswerBox
                              {...field}
                              hint={hint}
                              hintId={hintId}
                              placeholder={hint ?? field.placeholder}
                              // Opened by a click on "Something else": focused to type in. Chosen
                              // from the keyboard, focus stays on the rows, so Up and Down still move.
                              autoFocus={!!q.options?.length && otherFocus}
                              className={textSize}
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
                                  // Filled at once, the caret then at its end: a frame later, it
                                  // could land in words typed meanwhile.
                                  flushSync(() => changeText(hint));
                                  box.setSelectionRange(hint.length, hint.length);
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

/** The chat card's mark for a choice: a round radio, or a square checkbox filled with a check. */
function ChoiceMark({ multiple, selected }: { multiple: boolean; selected: boolean }) {
  return (
    <span
      aria-hidden
      className={`mt-[3px] flex size-[14px] shrink-0 items-center justify-center border transition-colors ${multiple ? "rounded-[4px]" : "rounded-full"} ${selected ? "border-foreground bg-foreground text-background" : "border-muted-foreground/50"}`}
    >
      {selected &&
        (multiple ? (
          <Check className="size-ds-icon-xs" />
        ) : (
          <span className="size-[6px] rounded-full bg-background" />
        ))}
    </span>
  );
}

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
 * as many lines as it needs. Each row is an option card, as setup's are: a soft fill, and the 1px ink
 * edge once chosen, with its letter key in the primary colour. "Something else" is the last row,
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
  const row = letteredOptionRow;
  return (
    <div
      role={q.multiSelect ? "group" : "radiogroup"}
      aria-label={q.question}
      data-plain-choices=""
      className="flex flex-col gap-ds-2"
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
            className={`${row} ${optionCard(selected)}`}
            onClick={() => onChoose(option.label)}
          >
            <OptionLetter index={index} selected={selected} />
            <span className="min-w-0 flex-1">
              <span className="block text-ui font-medium break-words text-fg-primary">
                {recommended === option.label ? withoutRecommended(option.label) : option.label}
                {recommended === option.label && (
                  <span
                    data-recommended=""
                    className="ml-ds-2 text-xs font-normal text-fg-secondary"
                  >
                    {" Recommended"}
                  </span>
                )}
              </span>
              {option.description && (
                <span className="block text-xs break-words text-fg-secondary">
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
          <div
            data-choice-row=""
            data-other-row=""
            className={`${row} items-center ${optionCard(true)}`}
          >
            <OptionLetter index={options.length} selected />
            <input
              {...field}
              type={q.isSecret ? "password" : "text"}
              // Chosen, the row is the field, focused to type in.
              autoFocus
              placeholder="Something else"
              className="min-w-0 flex-1 bg-transparent text-ui outline-none placeholder:text-fg-tertiary"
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
            className={`${row} ${optionCard(otherOpen)}`}
            onClick={(event) => onOther(event.detail > 0)}
          >
            <OptionLetter index={options.length} selected={otherOpen} />
            <span className="min-w-0 flex-1 text-ui font-medium text-fg-primary">
              Something else
            </span>
          </button>
        ))}
    </div>
  );
}

/** How long a picked choice shows as picked before the card moves on: the base motion length. */
const PICK_BEAT = Number.parseInt(primitive.motion.duration.base, 10);

/**
 * How long after the question changes a pointer's click is ignored, the slow motion length: a
 * double click on Next would otherwise pick a row of the next question, or send the last one.
 */
const SETTLE = Number.parseInt(primitive.motion.duration.slow, 10);

/**
 * Skip waits twice as long: on consecutive questions it can take the place Next or Submit had, so
 * a second click after either would pass over the next question, or send the last one.
 */
const SKIP_SETTLE = 2 * SETTLE;

/**
 * The chat's question card, one question at a time: the question as its title with the X that
 * dismisses it beside it, the Needs you dialog's lettered rows, and one row of controls under them:
 * arrows and a count to page on its left, Skip and the answer's button on its right. Only optional
 * questions can be skipped. Dismissal applies to the whole request. A single choice answers its question and
 * moves on; a multiple choice or a typed answer waits for Next. The last one sends every answer
 * at once, as the stacked card does, built the same way. It has no Cancel turn: the composer
 * stops the turn. Secret questions, sign-in pages and approvals never come here (`pageable`).
 */
function PagedQuestions({
  pending,
  disabled,
  reveal = false,
  asker,
  onRespond,
}: Pick<PendingInputProps, "pending" | "disabled" | "reveal" | "asker" | "onRespond">) {
  const questions = pending.questions;
  const last = questions.length - 1;
  const [page, setPage] = useState(0);
  // Whether the person has paged yet: the first question arrives with the card, which the dock
  // already reveals; only a change of question fades in.
  const [turned, setTurned] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>(() =>
    Object.fromEntries(questions.map((q) => [q.id, q.defaultValue ?? ""])),
  );
  // Which questions' "Something else" is chosen: typing in its field chooses it, clearing the
  // field or its checkbox unchoose it. One with words already starts chosen.
  const [otherOpen, setOtherOpen] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(questions.map((q) => [q.id, !!q.defaultValue])),
  );
  const hintId = useId();
  const otherId = useId();
  const section = useRef<HTMLElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const heading =
    asker && pending.kind === "questions" ? `${asker} needs your input` : pending.title;
  const declineLabel = pending.decisionLabels?.decline ?? "Dismiss";
  // Never empty: `pageable` sends only requests with a question here.
  const q = questions[Math.min(page, last)] ?? NO_QUESTION;
  const options = q.options ?? [];
  // The words that count as a question's answer: a question with no choices, or "Something else".
  const typed = (state: State, question: AgentPending["questions"][number]) =>
    !question.options?.length || state.otherOpen[question.id]
      ? (state.other[question.id] ?? "")
      : "";
  const answered = (state: State, question: AgentPending["questions"][number]) =>
    !!state.answers[question.id]?.length || !!typed(state, question).trim();
  const state: State = { answers, other, otherOpen };
  const beat = useRef<number | undefined>(undefined);
  const stopBeat = () => window.clearTimeout(beat.current);
  // Whether a click from the pointer is ignored now; `settling` only marks it for tests, nothing
  // shows as disabled meanwhile.
  const settleNow = useRef(false);
  const settleTimer = useRef<number | undefined>(undefined);
  const [settling, setSettling] = useState(false);
  // Skip's own, longer wait, marked apart for tests the same way.
  const skipSettleNow = useRef(false);
  const skipSettleTimer = useRef<number | undefined>(undefined);
  const [skipSettling, setSkipSettling] = useState(false);
  useEffect(
    () => () => {
      window.clearTimeout(beat.current);
      window.clearTimeout(settleTimer.current);
      window.clearTimeout(skipSettleTimer.current);
    },
    [],
  );
  // Only when it appears: a reader who scrolled away keeps their place.
  const [revealOnce] = useState(reveal);
  useEffect(() => {
    if (!revealOnce) return;
    const frame = requestAnimationFrame(() => section.current && revealIn(section.current));
    return () => cancelAnimationFrame(frame);
  }, [revealOnce]);
  // The cap above leaves the dock the room it is given at most, but the dock also holds the turn's
  // status and notices, and gives up room as the composer grows: whatever still overflows it, the
  // card takes off its own height, so only its rows scroll. Measured afresh each time, uncapped
  // first, so it grows back when room comes.
  useEffect(() => {
    const card = section.current;
    const dock = card?.closest<HTMLElement>(".chat-prompts");
    if (!card || !dock) return;
    let frame = 0;
    const fit = () => {
      frame = 0;
      card.style.maxHeight = "";
      const over = dock.scrollHeight - dock.clientHeight;
      if (over <= 1) return;
      const floor = 12 * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      card.style.maxHeight = `${Math.max(floor, card.offsetHeight - over)}px`;
      // Its rows grew smaller: the row being answered stays in view.
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && card.contains(focused)) revealFocused(focused);
    };
    const observer = new ResizeObserver(() => {
      if (!frame) frame = requestAnimationFrame(fit);
    });
    observer.observe(dock);
    observer.observe(card);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  // Paged by a row or a button that goes with the page: focus moves to the new page's rows, so
  // the keyboard carries on from there. An arrow keeps focus while it can still be pressed.
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    const root = section.current;
    const active = document.activeElement;
    if (!root) return;
    if (active && active !== document.body && root.contains(active) && !active.matches(":disabled"))
      return;
    root
      .querySelector<HTMLElement>(
        '[data-choice-row][tabindex="0"]:not(:disabled), [data-answer-box]:not(:disabled)',
      )
      ?.focus();
  }, [page]);
  const go = (to: number) => {
    stopBeat();
    moved.current = true;
    settleNow.current = true;
    window.clearTimeout(settleTimer.current);
    setSettling(true);
    settleTimer.current = window.setTimeout(() => {
      settleNow.current = false;
      setSettling(false);
    }, SETTLE);
    skipSettleNow.current = true;
    window.clearTimeout(skipSettleTimer.current);
    setSkipSettling(true);
    skipSettleTimer.current = window.setTimeout(() => {
      skipSettleNow.current = false;
      setSkipSettling(false);
    }, SKIP_SETTLE);
    setTurned(true);
    setPage(Math.max(0, Math.min(last, to)));
  };
  // Sends every answer, as the stacked card builds them; a required question left unanswered is
  // shown instead.
  const submit = (current: State) => {
    const missing = questions.findIndex((x) => x.required !== false && !answered(current, x));
    if (missing >= 0) {
      go(missing);
      return;
    }
    // Nothing answered at all, every question skipped: the request is dismissed.
    if (!questions.some((x) => answered(current, x)) && pending.decisions.includes("decline")) {
      void onRespond({ decision: "decline" });
      return;
    }
    void onRespond({
      answers: Object.fromEntries(
        questions.map((x) => {
          const words = typed(current, x);
          return [
            x.id,
            [
              ...(current.answers[x.id] ?? []),
              ...(x.multiline && words ? [words] : words.trim() ? [words.trim()] : []),
            ],
          ];
        }),
      ),
    });
  };
  // Passes over the question, leaving it unanswered, and moves on; the last one sends.
  const skip = () => {
    if (disabled || q.required !== false) return;
    stopBeat();
    const next: State = {
      answers: { ...answers, [q.id]: [] },
      other: { ...other, [q.id]: "" },
      otherOpen: { ...otherOpen, [q.id]: false },
    };
    setAnswers(next.answers);
    setOther(next.other);
    setOtherOpen(next.otherOpen);
    if (page < last) go(page + 1);
    else submit(next);
  };
  const advance = (current: State = state) => {
    if (disabled) return;
    if (page < last) go(page + 1);
    else submit(current);
  };
  const pick = (label: string) => {
    if (q.multiSelect) {
      setAnswers((current) => {
        const shown = current[q.id] ?? [];
        return {
          ...current,
          [q.id]: shown.includes(label) ? shown.filter((v) => v !== label) : [...shown, label],
        };
      });
      return;
    }
    const next: State = {
      answers: { ...answers, [q.id]: [label] },
      other: { ...other, [q.id]: "" },
      otherOpen: { ...otherOpen, [q.id]: false },
    };
    setAnswers(next.answers);
    setOther(next.other);
    setOtherOpen(next.otherOpen);
    // The pick shows as picked for a beat, then the card moves on.
    stopBeat();
    const from = page;
    beat.current = window.setTimeout(() => {
      if (from < last) go(from + 1);
      else submit(next);
    }, PICK_BEAT);
  };
  // A multiple choice's "Something else" checkbox: unticks it, keeping its words; ticks it again
  // when it has words; empty, it puts the caret in the field, where typing ticks it.
  const toggleOther = (row: HTMLElement | null) => {
    stopBeat();
    if (otherOpen[q.id]) setOtherOpen((current) => ({ ...current, [q.id]: false }));
    else if (other[q.id]) setOtherOpen((current) => ({ ...current, [q.id]: true }));
    else row?.querySelector("textarea")?.focus();
  };
  const changeText = (value: string) => {
    stopBeat();
    setOther((current) => ({ ...current, [q.id]: value }));
    // Words in "Something else" choose it, in place of a single choice's pick.
    if (options.length) setOtherOpen((current) => ({ ...current, [q.id]: value !== "" }));
    if (!q.multiSelect) setAnswers((current) => ({ ...current, [q.id]: [] }));
  };
  // A question with no choices has the answer box alone; "Something else" is typed in its row.
  const boxOpen = !options.length;
  const waiting = answered(state, q);
  const chosen = answers[q.id] ?? [];
  // "Something else" counts once it has words: ticked and empty, it is no answer yet.
  const count = chosen.length + (otherOpen[q.id] && other[q.id]?.trim() ? 1 : 0);
  const finish = last === 0 ? "Submit answer" : "Submit answers";
  const multiple = !!q.multiSelect && !!options.length;
  // A multiple choice always has Next, off until something is chosen; other questions get it once
  // words are typed. A single choice answers itself, so it has none, though its row keeps the room
  // one takes. Skip sits before it on every question it can pass over.
  const action =
    multiple || (waiting && !!typed(state, q).trim())
      ? { label: page === last ? finish : "Next", ready: waiting }
      : undefined;
  // The agent's short label for the question, a line above it; not when it only numbers it.
  const header = q.header.trim();
  const shownHeader =
    !!header && !/^question\s*\d*$/i.test(header) && header !== q.question.trim()
      ? header
      : undefined;
  const fade = !turned
    ? ""
    : "animate-in fade-in-0 duration-(--ds-motion-duration-quick) ease-ds-out motion-reduce:animate-none";
  return (
    <section
      ref={section}
      aria-label={heading}
      // Sits below the timeline, outside its selectable area: what it asks is worth copying too.
      data-pending-input
      data-paged-questions=""
      data-settling={settling ? "" : undefined}
      data-skip-settling={skipSettling ? "" : undefined}
      // Capped, as the approval card is, to the room the chat can give it: a tall question keeps its
      // title row and its bottom row in view, only its rows scroll, and never the dock around it.
      // At its least it still has room for two lines of the question and a choice.
      className="selectable flex max-h-[max(calc(100cqh-12rem),15rem)] min-w-0 flex-col gap-ds-3 overflow-hidden rounded-xl border bg-card p-ds-4 shadow-sm"
      onClickCapture={(event) => {
        // A pointer's click has a count; one from the keyboard has none and is never held back.
        if (event.detail === 0) return;
        const button = (event.target as HTMLElement).closest("button");
        if (!button) return;
        if (!(button.hasAttribute("data-skip") ? skipSettleNow : settleNow).current) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onKeyDownCapture={(event) => {
        // A held shortcut can follow focus onto the next question. Only a fresh press can
        // choose or submit an answer. Leave typing, line breaks and arrow navigation alone.
        if (
          !event.repeat ||
          event.nativeEvent.isComposing ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey
        )
          return;
        const typing = (event.target as HTMLElement).closest(
          "input, textarea, select, [contenteditable='true']",
        );
        if ((event.key === "Enter" && !event.shiftKey) || (!typing && /^[a-z]$/i.test(event.key))) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
        const target = event.target as HTMLElement;
        if (target.closest("input, textarea, select, [contenteditable='true']")) return;
        const rows = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>("[data-choice-row]"),
        );
        if (/^[a-z]$/i.test(event.key)) {
          const row = rows[event.key.toLowerCase().charCodeAt(0) - 97];
          if (!row) return;
          // "Something else": its letter goes to the field, or among several to its checkbox,
          // which ticks or unticks it as a letter does any other row.
          const control =
            row instanceof HTMLButtonElement ? row : row.querySelector<HTMLElement>("button");
          if (control?.matches(":disabled")) return;
          event.preventDefault();
          if (!control) {
            focusRow(row);
            return;
          }
          control.focus();
          control.click();
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          // Up and Down move between the rows; only a pick moves on.
          if (!rows.length) return;
          event.preventDefault();
          const at = rows.findIndex((row) => row.contains(target));
          const next =
            at < 0
              ? event.key === "ArrowDown"
                ? rows[0]
                : rows.at(-1)
              : rows[(at + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length];
          if (next) focusRow(next);
        }
      }}
    >
      {/* The question, its header above it, and at its right end the X that dismisses it. A
          long question scrolls in the room the card can spare, two lines at the least, so its
          rows and its bottom row are never squeezed out. */}
      <div
        // Each question starts at its first line, wherever the one before was scrolled to.
        key={`title-${page}`}
        data-question-title=""
        className="flex max-h-[max(calc(100cqh-28rem),3rem)] min-w-0 shrink-0 items-start gap-ds-2 overflow-y-auto"
      >
        <div className="flex min-w-0 flex-1 flex-col">
          {shownHeader && (
            <p
              key={`header-${page}`}
              data-question-header=""
              className={`truncate text-xs text-fg-secondary ${fade}`}
            >
              {shownHeader}
            </p>
          )}
          <h3
            key={page}
            // A wrapping row, so the gap before "Optional" sits only beside the question: wrapped to
            // a line of its own, the label starts at the title's edge.
            className={`flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-ui leading-6 font-medium break-words text-fg-primary ${fade}`}
          >
            <span className="min-w-0">{q.question}</span>
            {q.required === false && (
              <span className="text-xs font-normal text-fg-secondary">Optional</span>
            )}
          </h3>
        </div>
        {pending.decisions.includes("decline") && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="mobile-hit-area"
            aria-label={declineLabel}
            disabled={disabled}
            onClick={() => {
              stopBeat();
              void onRespond({ decision: "decline" });
            }}
          >
            <X aria-hidden />
          </Button>
        )}
      </div>
      <div key={page} className={`flex min-h-0 min-w-0 flex-col gap-ds-3 ${fade}`}>
        {/*
          The rows scroll inside the card, their ends fading where there is more, as every list
          does. The thumb runs in a gutter of its own beside them, reaching into the card's
          padding, so it never sits on a row or its edge; a row brought into view keeps clear of
          the fade.
        */}
        <div className="relative -mr-ds-2 flex min-h-0 min-w-0 flex-col">
          <EdgeFade scroller={rows} className="min-h-0">
            <div
              ref={rows}
              data-question-rows=""
              className={`flex min-h-0 min-w-0 scroll-py-(--ds-size-edge-fade-small) flex-col gap-ds-3 overflow-y-auto pr-ds-2 ${HIDE_NATIVE_SCROLLBAR}`}
            >
              {!!options.length && (
                <div
                  role={q.multiSelect ? "group" : "radiogroup"}
                  aria-label={q.question}
                  className="flex flex-col gap-ds-2"
                >
                  {options.map((option, index) => {
                    const selected = chosen.includes(option.label);
                    return (
                      <OptionRow
                        key={option.label}
                        option={option}
                        index={index}
                        selected={selected}
                        multiple={!!q.multiSelect}
                        tabbable={q.multiSelect || selected || (!chosen.length && index === 0)}
                        disabled={disabled}
                        onPick={() => pick(option.label)}
                      />
                    );
                  })}
                  {q.allowOther !== false && (
                    // "Something else" is a field from the start, in a row as the others are: its
                    // letter, or among several its checkbox, and its words where a label would be. A
                    // click anywhere on it puts the caret in the field.
                    <label
                      // The field, not a multiple choice's checkbox before it, takes the row's clicks.
                      htmlFor={otherId}
                      data-choice-row=""
                      data-other-row=""
                      className={`${letteredOptionRow} ${optionCard(!!otherOpen[q.id])} cursor-text focus-within:border-focus`}
                    >
                      {q.multiSelect ? (
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={!!otherOpen[q.id]}
                          aria-label="Something else"
                          disabled={disabled}
                          className="mobile-hit-area flex w-[18px] shrink-0 cursor-default justify-center rounded-[4px] outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          onClick={(event) => {
                            event.preventDefault();
                            toggleOther(event.currentTarget.closest("label"));
                          }}
                        >
                          <ChoiceMark multiple selected={!!otherOpen[q.id]} />
                        </button>
                      ) : (
                        <OptionLetter index={options.length} selected={!!otherOpen[q.id]} />
                      )}
                      <OtherField
                        id={otherId}
                        aria-label={`Other answer: ${q.question}`}
                        placeholder={q.placeholder ?? "Something else"}
                        value={other[q.id] ?? ""}
                        disabled={disabled}
                        maxLength={16000}
                        onText={changeText}
                        onEnter={() => {
                          if (waiting || q.required === false) advance();
                        }}
                      />
                      {!q.multiSelect && otherOpen[q.id] && <RowEnd selected />}
                    </label>
                  )}
                </div>
              )}
              {boxOpen && (
                <div className="relative">
                  <AnswerBox
                    aria-label={q.question}
                    value={other[q.id] ?? ""}
                    hintId={hintId}
                    placeholder={q.placeholder ?? "Type your answer…"}
                    disabled={disabled}
                    maxLength={16000}
                    className="text-ui"
                    onChange={(event) => changeText(event.target.value)}
                    onKeyDown={(event) => {
                      // Enter moves on; Shift+Enter starts a line.
                      if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing)
                        return;
                      event.preventDefault();
                      if (waiting || q.required === false) advance();
                    }}
                  />
                </div>
              )}
            </div>
          </EdgeFade>
          <OverlayScrollbar target={rows} />
        </div>
        {/*
          Every control but the X in one row, always there and a button's height, so the card keeps
          its height as a button comes. The card sits on the composer, so the row stays where it is
          on screen as the questions change height. Paging on its left, then a multiple choice's
          count; the answer's buttons on its right. Only when they cannot share one line, in a
          narrow pane, the buttons wrap to a second, still at the right.
        */}
        <div
          data-question-actions=""
          className="flex min-h-(--ds-size-control) min-w-0 shrink-0 flex-wrap items-center gap-ds-2 whitespace-nowrap"
        >
          {(last > 0 || multiple) && (
            <div className="flex shrink-0 items-center gap-ds-1">
              {last > 0 && (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="mobile-hit-area"
                    aria-label="Previous question"
                    disabled={disabled || page === 0}
                    onClick={() => go(page - 1)}
                  >
                    <ChevronLeft aria-hidden />
                  </Button>
                  <span className="text-xs text-fg-secondary tabular-nums select-none">
                    {page + 1} of {questions.length}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="mobile-hit-area"
                    aria-label="Next question"
                    disabled={disabled || page === last || (q.required !== false && !waiting)}
                    onClick={() => go(page + 1)}
                  >
                    <ChevronRight aria-hidden />
                  </Button>
                </>
              )}
              {multiple && (
                <span
                  className={`text-xs text-fg-secondary tabular-nums select-none ${last > 0 ? "ml-ds-2" : ""}`}
                  aria-live="polite"
                >
                  {count} selected
                </span>
              )}
            </div>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-ds-2">
            {q.required === false && (
              <Button
                type="button"
                variant="outline"
                className="mobile-hit-area"
                data-skip=""
                disabled={disabled}
                onClick={skip}
              >
                Skip
              </Button>
            )}
            {action && (
              <Button
                type="button"
                className="mobile-hit-area"
                disabled={disabled || !action.ready}
                onClick={() => advance()}
              >
                {action.label}
              </Button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

const NO_QUESTION: AgentPending["questions"][number] = {
  id: "",
  header: "",
  question: "",
  isSecret: false,
  options: null,
};

interface State {
  answers: Record<string, string[]>;
  other: Record<string, string>;
  otherOpen: Record<string, boolean>;
}

/**
 * A paged choice. Agents can send long ones, so on a desktop its label keeps to one line and its
 * description to two, on a phone to two and three, each cut with an ellipsis; "Recommended" stays
 * in view beside a cut label. Cut, hovering the row shows the whole of both in the tooltip under it,
 * which touch has none of; whole, there is no tooltip.
 */
function OptionRow({
  option,
  index,
  selected,
  multiple,
  tabbable,
  disabled,
  onPick,
}: {
  option: NonNullable<AgentPending["questions"][number]["options"]>[number];
  index: number;
  selected: boolean;
  multiple: boolean;
  tabbable: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  const compact = useContext(CompactLayoutContext);
  const recommended = /\(recommended\)\s*$/i.test(option.label);
  const label = recommended ? withoutRecommended(option.label) : option.label;
  // Whether either text is cut, measured again as the row's width changes.
  const [cut, setCut] = useState(false);
  const measure = useCallback((text: HTMLElement | null) => {
    if (!text) return;
    const check = () =>
      setCut(
        Array.from(text.querySelectorAll<HTMLElement>("[data-clamp]")).some(
          (part) =>
            part.scrollHeight > part.clientHeight + 1 || part.scrollWidth > part.clientWidth + 1,
        ),
      );
    check();
    const observer = new ResizeObserver(check);
    observer.observe(text);
    return () => observer.disconnect();
  }, []);
  return (
    <SidebarTooltip
      // Below its row, as the title bar's open, so it never covers the question; with no room
      // below in the window it opens above.
      place="title-bar"
      // Kept mounted when nothing is cut, so the row is never remade (and focus lost) as it measures.
      hidden={!cut}
      content={
        <>
          <span className="block font-medium">{label}</span>
          {option.description && <span className="block">{option.description}</span>}
        </>
      }
    >
      <button
        type="button"
        role={multiple ? "checkbox" : "radio"}
        aria-checked={selected}
        data-choice-row=""
        data-cut={cut ? "" : undefined}
        tabIndex={tabbable ? 0 : -1}
        disabled={disabled}
        className={`group/choice ${letteredOptionRow} ${optionCard(selected)}`}
        onClick={onPick}
      >
        <RowMark index={index} multiple={multiple} selected={selected} />
        <span ref={measure} className="min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-ds-2">
            <span
              data-clamp=""
              className={`min-w-0 text-ui font-medium text-fg-primary ${compact ? "line-clamp-2 break-words" : "truncate"}`}
            >
              {label}
            </span>
            {recommended && (
              <span data-recommended="" className="shrink-0 text-xs font-normal text-fg-secondary">
                {" Recommended"}
              </span>
            )}
          </span>
          {option.description && (
            <span
              data-clamp=""
              className={`text-xs break-words text-fg-secondary ${compact ? "line-clamp-3" : "line-clamp-2"}`}
            >
              {option.description}
            </span>
          )}
        </span>
        {!multiple && <RowEnd selected={selected} />}
      </button>
    </SidebarTooltip>
  );
}

/**
 * "Something else", typed in its own row: one line at first, it grows with its words as the answer
 * box does, then scrolls. Enter moves on; Shift+Enter starts a line.
 */
function OtherField({
  value,
  onText,
  onEnter,
  ...props
}: Omit<ComponentProps<"textarea">, "value" | "onChange" | "onKeyDown"> & {
  value: string;
  onText: (value: string) => void;
  onEnter: () => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  useTextareaAutosize(box, value, true, false);
  // Focused, and as it grows with its words, its row and so its last line stay in view among the
  // rows that scroll, clear of their fading edge.
  useEffect(() => {
    const field = box.current;
    if (!field) return;
    const reveal = () => {
      if (document.activeElement === field) revealFocused(field);
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(field);
    field.addEventListener("focus", reveal);
    return () => {
      observer.disconnect();
      field.removeEventListener("focus", reveal);
    };
  }, []);
  return (
    <textarea
      {...props}
      ref={box}
      rows={1}
      value={value}
      data-answer-box=""
      className="block max-h-38 min-w-0 flex-1 resize-none appearance-none overflow-y-auto bg-transparent p-0 text-ui text-fg-primary outline-none placeholder:text-fg-tertiary"
      onChange={(event) => onText(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        onEnter();
      }}
    />
  );
}

/**
 * Keeps what has focus among the rows in view. A row comes into view whole, clear of the fading
 * edges. A field being typed in brings its row's end into view, and with it the last line: a row
 * taller than the room would otherwise line up by its top, leaving that line under the bottom fade.
 * The field's row is the last, so reaching its end reaches the end of the rows, where nothing fades.
 */
function revealFocused(focused: HTMLElement) {
  const row = focused.closest<HTMLElement>("[data-choice-row]") ?? focused;
  const scroller = row.closest<HTMLElement>("[data-question-rows]");
  if (!(focused instanceof HTMLTextAreaElement) || !scroller) {
    row.scrollIntoView({ block: "nearest" });
    return;
  }
  const below = row.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom;
  if (below <= 0) return;
  const end = scroller.scrollHeight - scroller.clientHeight;
  const top = scroller.scrollTop + below;
  // Rows still past it would fade the line: past the fade's length too.
  scroller.scrollTop = top < end - 1 ? Math.min(end, top + EDGE_FADE.small) : end;
}

/** Puts focus on a paged row, or on the field "Something else" is typed in. */
function focusRow(row: HTMLElement) {
  if (row instanceof HTMLButtonElement) row.focus();
  else row.querySelector("textarea")?.focus();
}

/**
 * A paged row's mark on its left: a multiple choice's checkbox, in the room a letter takes, so the
 * rows' words line up either way; a single choice's letter key. Letter keys pick either.
 */
function RowMark({
  index,
  multiple,
  selected,
}: {
  index: number;
  multiple: boolean;
  selected: boolean;
}) {
  return multiple ? (
    <span aria-hidden className="flex w-[18px] shrink-0 justify-center">
      <ChoiceMark multiple selected={selected} />
    </span>
  ) : (
    <OptionLetter index={index} selected={selected} />
  );
}

/**
 * A single choice's right end: a tick on the chosen row, and under a pointer that hovers on the row
 * it is over. Touch has no hover, so only the chosen row's.
 */
function RowEnd({ selected }: { selected: boolean }) {
  return (
    <Check
      aria-hidden
      data-row-tick=""
      className={`mt-[3px] size-ds-icon-sm shrink-0 text-fg-secondary transition-opacity duration-(--ds-motion-duration-fast) ${selected ? "" : "hidden opacity-0 group-hover/choice:opacity-100 [@media(hover:hover)]:block"}`}
    />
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

/** Show the actual request once, even when its summary was cut short by the provider. */
export function CommandPreview({ command, lead }: { command: string; lead: string }) {
  const [open, setOpen] = useState(false);
  const [clipped, setClipped] = useState(false);
  const id = useId();
  const measure = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const check = () => setClipped(node.scrollHeight > node.clientHeight + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const reason = lead.startsWith(command)
    ? lead.slice(command.length).trim()
    : command.startsWith(lead.trim())
      ? ""
      : lead;
  return (
    <>
      {reason && (
        <p className="text-xs wrap-anywhere whitespace-pre-wrap text-fg-secondary">{reason}</p>
      )}
      <div className="rounded-ds-sm bg-surface-sunken px-ds-3 py-ds-2">
        <pre
          id={id}
          ref={open ? undefined : measure}
          className={`font-mono text-ui wrap-anywhere whitespace-pre-wrap ${open ? "max-h-40 overflow-auto" : "line-clamp-3"}`}
        >
          {command}
        </pre>
        {(clipped || open) && (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={id}
            className="mt-ds-1 flex cursor-pointer items-center gap-ds-1 rounded-ds-sm text-xs text-fg-secondary hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-focus pointer-coarse:min-h-(--ds-size-touch)"
            onClick={() => setOpen(!open)}
          >
            <ChevronRight className={`size-ds-icon-xs ${open ? "rotate-90" : ""}`} aria-hidden />
            {open ? "Show less" : "Show full command"}
          </button>
        )}
      </div>
    </>
  );
}

/** Never infer a command's working folder from its project, or its host from another pane. */
function CommandLocation({ folder, directory }: { folder: string | undefined; directory: string }) {
  const home = useHomePath();
  const transport = useContext(TerminalConnectionContext);
  const host = useFleet()?.sources.find(
    (source) => transport && source.connection.transport === transport,
  )?.host;
  const remote = host && host.machineId !== "local";
  const changed = folder && folder !== directory;
  if (!remote && !changed) return null;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-ds-4 gap-y-ds-1 text-xs text-fg-secondary">
      {remote && (
        <span className="flex min-w-0 items-center gap-ds-1" title={host.label}>
          <Server className="size-ds-icon-sm shrink-0" aria-hidden />
          <span className="sr-only">Machine </span>
          <span className="wrap-anywhere">{host.label}</span>
        </span>
      )}
      {changed && (
        <span className="flex min-w-0 items-center gap-ds-1" title={folder}>
          <Folder className="size-ds-icon-sm shrink-0" aria-hidden />
          <span className="sr-only">Runs in </span>
          <span className="wrap-anywhere">{home(folder)}</span>
        </span>
      )}
    </div>
  );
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
          className={`size-ds-icon-xs transition-transform duration-(--ds-motion-duration-quick) ease-ds-move motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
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
              ? "bg-status-success-bg text-status-success"
              : line.startsWith("-")
                ? "bg-status-danger-bg text-status-danger"
                : ""
          }
        >
          {line || " "}
        </div>
      ))}
    </pre>
  );
}
