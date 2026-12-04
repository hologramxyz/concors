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
import { useShortPath } from "./short-path";
import { pressSource } from "./press-source";
export function PendingInput({
  pending,
  item,
  disabled,
  reveal = false,
  embeddedQuestion = false,
  embeddedTitle,
  embeddedActions,
  frameless = false,
  bot,
  onRespond,
}: {
  pending: AgentPending;
  /** In a bot's own chat, the bot's name: its question reads "Builder needs your input". */
  bot?: string | null | undefined;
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
  onRespond: (value: {
    decision?: "accept" | "decline" | "cancel";
    actionId?: string;
    answers?: Record<string, string[]>;
    /** Which control sent a decline or cancel, and how (see `pressSource`), for the daemon's log. */
    source?: string;
  }) => Promise<void>;
}) {
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>(() =>
    Object.fromEntries(pending.questions.map((q) => [q.id, q.defaultValue ?? ""])),
  );
  const label = (decision: "accept" | "decline" | "cancel") =>
    pending.decisionLabels?.[decision] ??
    (decision === "accept" ? "Allow once" : decision === "decline" ? "Dismiss" : "Cancel turn");
  const Icon = pending.kind === "approval" ? ShieldAlert : MessageCircleQuestionMark;
  const place = embeddedQuestion ? "Needs you dialog" : "chat";
  // A lone question needs no "Question 1" label; several are numbered so answers can be matched.
  const numbered = pending.questions.length > 1;
  const { lead, grants, tool, target, path } = approvalParts(pending);
  // A bot asks in its own name, where a worker chat's question names its agent.
  const heading = bot && pending.kind === "questions" ? `${bot} needs your input` : pending.title;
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
  const command = review?.view.kind === "command" ? review.view.command?.trim() : undefined;
  // A command leads in plain words (what Claude Code says it is for, or "Run a command"), so its
  // details always hold it in full.
  const view = reviewView(review, !command && !!review?.repeats && !clipped);
  const reviewable = !!view;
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
        onClick={(event) =>
          void onRespond({
            decision,
            source: pressSource(event, `${place} ${label(decision)} button`),
          })
        }
      >
        {label(decision)}
      </Button>
    ));
  // Laid straight onto an Overview row or a Supervisor update: their two text sizes, and the small
  // outline answer every answer there is.
  const textSize = frameless ? "text-ui" : "text-sm";
  const submitButton = (
    <Button
      {...(frameless ? { size: "xs" as const, variant: "outline" as const } : {})}
      type="submit"
      form={formId}
      disabled={
        disabled ||
        pending.questions.some(
          (q) => q.required !== false && !answers[q.id]?.length && !other[q.id]?.trim(),
        )
      }
    >
      {pending.elicitation?.url
        ? "Authentication completed"
        : pending.questions.length > 1
          ? "Submit answers"
          : pending.questions.length
            ? "Submit answer"
            : "Continue"}
    </Button>
  );
  return (
    <section
      ref={section}
      aria-label={heading}
      // Sits below the timeline, outside its selectable area: what it asks is worth copying too.
      data-pending-input
      // An approval stays whole above the composer, its answers always in view: it is capped to
      // the room the chat can give it, and its details scroll inside it, never the dock around it.
      className={`selectable min-w-0 overflow-hidden ${frameless ? "" : "rounded-xl border bg-card shadow-sm"} ${pending.kind === "approval" ? "flex max-h-[max(calc(100cqh-12rem),12rem)] flex-col" : ""}`}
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
                {/* A command in plain words; the command itself is in "Review request details". */}
                {pending.kind === "approval" && command ? (
                  <p data-pending-plain="" className="text-xs break-words text-foreground">
                    {review?.description || "Run a command"}
                  </p>
                ) : (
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
                )}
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
                onClick={(event) =>
                  void onRespond({
                    decision: choice.decision,
                    ...(choice.actionId ? { actionId: choice.actionId } : {}),
                    ...(choice.decision === "accept"
                      ? {}
                      : { source: pressSource(event, `${place} ${choice.label} button`) }),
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
          <div className={frameless ? "space-y-5" : "space-y-5 px-4 pt-3 pb-4"}>
            {pending.elicitation?.url && (
              <a
                href={pending.elicitation.url}
                target="_blank"
                rel="noreferrer"
                className="block text-sm break-all underline"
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
                className: `w-full min-w-0 rounded-lg border bg-background px-3 py-2 ${textSize} outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 disabled:opacity-50`,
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
                <fieldset key={q.id} className="min-w-0 space-y-2.5">
                  <legend className="w-full">
                    {header && (
                      <span
                        className={`mb-1 block ${frameless ? "text-xs" : "text-[11px]"} font-medium tracking-wide text-muted-foreground uppercase`}
                      >
                        {header}
                      </span>
                    )}
                    <span
                      className={`block ${textSize} leading-snug font-medium break-words text-foreground`}
                    >
                      {embeddedQuestion && q.question.trim() === embeddedTitle?.trim() ? (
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
                  {!!q.options?.length && (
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
                                        (["ArrowDown", "ArrowRight"].includes(event.key) ? 1 : -1) +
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
                                {option.label}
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
                  )}
                  {(q.allowOther !== false || !q.options?.length) &&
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
 * "Review request details", closed at first, and the details it opens (see
 * `ApprovalDetailsView`). The approval card and the Supervisor chat's pending block both use it,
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
  short = (path) => path,
}: {
  view: ApprovalView;
  /** Plain text that is sentences, not code: the same box, in the text's own font. */
  prose?: boolean;
  /** A path as shown; the full one stays in its tooltip when they differ. */
  short?: (path: string) => string;
}) {
  const path = (full: string) => {
    const shown = short(full);
    return { children: shown, title: shown === full ? undefined : full };
  };
  return (
    <OverlayScroll className="chat-scroll max-h-40 min-h-0 overflow-auto rounded-lg border bg-background px-3 py-2 text-xs">
      {view.kind === "write" ? (
        <>
          <p className="mb-2 font-mono break-words text-muted-foreground" {...path(view.path)} />
          <DiffLines diff={view.diff} />
        </>
      ) : view.kind === "edit" ? (
        <div className="space-y-3">
          {view.files.map((file) => (
            <div key={file.path}>
              <p
                className="mb-2 font-mono break-words text-muted-foreground"
                {...path(file.path)}
              />
              <DiffLines diff={file.diff} />
            </div>
          ))}
        </div>
      ) : view.kind === "command" ? (
        <div className="space-y-2">
          {view.command && (
            <pre className="font-mono break-words whitespace-pre-wrap">{view.command}</pre>
          )}
          {view.folder && (
            <p className="break-words text-muted-foreground" title={path(view.folder).title}>
              Runs in {path(view.folder).children}
            </p>
          )}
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
