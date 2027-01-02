import { useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { TaskStage, TeamView } from "@concors/api-client";
import { cn } from "cn";
import { CompactLayoutContext } from "@/components/compact-layout";
import { usePageActions, WindowBandContext } from "@/window/band";
import { useWindowChrome } from "@/window/context";
import { useBotPlacement } from "./bot-placement";
import { linkedSession } from "@/agents/linked-session";
import { SessionLink } from "@/agents/session-link";
import { BotAvatar, PersonAvatar } from "./avatars";

/** The icon system's 1.5px stroke on the 24 grid, at 14px. */
const STROKE_14 = (24 * 1.5) / 14;

/**
 * A task's stage as Linear draws it: a dashed ring, a ring, a ring filling up, a check. On the
 * icon system's 24 grid at 14px, with its 1.5px line. Its colours are the design system's:
 * secondary text before work starts, ink while working, the info colour in review and the success
 * colour when done.
 */
export function StageIcon({ stage, className }: { stage: TaskStage; className?: string }) {
  const color = {
    backlog: "var(--ds-text-secondary)",
    todo: "var(--ds-text-secondary)",
    working: "var(--ds-text-primary)",
    review: "var(--ds-status-info-mark)",
    done: "var(--ds-status-success-mark)",
  }[stage];
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      data-stage-icon={stage}
      className={cn("size-ds-icon-sm shrink-0", className)}
    >
      {stage === "done" ? (
        <>
          <circle cx="12" cy="12" r="10" fill={color} />
          <path
            d="M7.5 12 10.6 15.1 16.4 8.9"
            stroke="var(--ds-text-on-action)"
            strokeWidth={STROKE_14}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : (
        <>
          <circle
            cx="12"
            cy="12"
            r="9"
            fill="none"
            stroke={color}
            strokeWidth={STROKE_14}
            // Twelve even dashes round the ring.
            strokeDasharray={
              stage === "backlog" ? `${(Math.PI * 18) / 20} ${(Math.PI * 18) / 30}` : undefined
            }
          />
          {stage === "working" && <path d="M12 7a5 5 0 0 1 0 10z" fill={color} />}
          {stage === "review" && <path d="M12 7a5 5 0 1 1-5 5h5z" fill={color} />}
        </>
      )}
    </svg>
  );
}

/**
 * A page's header row: its title, what it is about, and its actions. On desktop it is drawn in the
 * window's band, level with the sidebar's controls: the title starts at the content panel's left
 * edge and the actions end at its right one, and the panel starts with the page's content. With the
 * bots placed top right the actions follow the title instead, so that end holds only bots. A phone
 * keeps it in the page, 48px tall.
 */
export function TeamHeader({
  icon,
  title,
  detail,
  selector,
  phone = "shown",
  overlay = false,
  shrinkActions = false,
  keepTitle = false,
  ownRow = false,
  children,
}: {
  icon?: ReactNode;
  title: ReactNode;
  /** On a phone the row floats over the top of the page with no line under it, sharing its 48px
   *  band with what floats there (an agent's avatar, AgentHeader, which names the page); the page
   *  scrolls under it. */
  overlay?: boolean;
  detail?: ReactNode;
  selector?: ReactNode;
  /** A conversation on the phone gives its header's room to the messages. */
  phone?: "shown" | "hidden";
  shrinkActions?: boolean;
  /** A short title stays whole in a narrow window: the selector beside it gives way instead. */
  keepTitle?: boolean;
  /** The row stays in the page, which something is drawn over (a thread over its channel on a
   *  phone): controls on the title's row would show through and act on what can't be seen. */
  ownRow?: boolean;
  children?: ReactNode;
}) {
  // The phone's own header already names the page; here only the page's controls remain.
  const compact = useContext(CompactLayoutContext);
  const windowChrome = useWindowChrome();
  const band = useContext(WindowBandContext);
  // Placed top right, the bots have the band's end to themselves: the page's actions sit beside
  // its title instead.
  const beside = useBotPlacement().placement === "top" && !compact && !!band;
  const actions = usePageActions();
  if (compact && ((!children && !selector) || phone === "hidden"))
    return <h2 className="sr-only">{title}</h2>;
  if (compact && actions && !overlay && !ownRow)
    return (
      <>
        <h2 className="sr-only">{title}</h2>
        {createPortal(
          <>
            {selector}
            <div className="flex shrink-0 items-center gap-1">{children}</div>
          </>,
          actions,
        )}
      </>
    );
  const content = (
    <>
      {!compact && icon}
      <h2
        data-page-title=""
        className={cn(
          compact ? "sr-only" : "min-w-0 truncate ds-page-title text-fg-primary",
          (shrinkActions || keepTitle) && "shrink-0",
        )}
      >
        {title}
      </h2>
      {selector}
      <span
        className={cn(
          "min-w-0 truncate text-xs text-fg-secondary",
          beside ? "empty:hidden" : "flex-1",
        )}
      >
        {!compact && detail}
      </span>
      <div
        data-page-actions=""
        className={cn(
          "flex items-center gap-1 empty:hidden",
          shrinkActions ? "min-w-0" : "shrink-0",
          // Beside the title they stand further from it than from each other, so they read as a
          // group of their own rather than as part of the name.
          beside && "ml-ds-4",
        )}
        data-tauri-drag-region="false"
      >
        {children}
      </div>
      {beside && <span className="min-w-0 flex-1" />}
    </>
  );
  if (!compact && band)
    return createPortal(
      <div
        data-page-header=""
        data-tauri-drag-region={windowChrome.enabled || windowChrome.inset ? "deep" : undefined}
        className="flex h-full min-w-0 flex-1 items-center gap-2 select-none"
      >
        {content}
      </div>,
      band,
    );
  return (
    <header
      className={cn(
        "flex h-ds-header shrink-0 items-center gap-2 px-ds-gutter select-none",
        overlay ? "absolute inset-x-0 top-0 z-30" : "border-b",
      )}
    >
      {content}
    </header>
  );
}

export function MessageAuthor({
  author,
  className,
}: {
  author: { name: string; kind: "person" | "bot" } | null;
  className?: string;
}) {
  return (
    <>
      <span data-message-author="" className={cn("min-w-0 truncate", className)}>
        {author?.name ?? "Former member"}
      </span>
      {author?.kind === "bot" && (
        <span className="shrink-0 rounded-ds-sm bg-fill-control px-ds-1 text-xs font-medium text-fg-secondary">
          Bot
        </span>
      )}
    </>
  );
}

export function AuthorAvatar({
  author,
  size = 20,
}: {
  author:
    | { kind: "bot"; id: string; name: string; appearance?: Record<string, unknown> | null }
    | ({ kind: "person" } & TeamView["members"][number])
    | null;
  size?: number;
}) {
  if (!author) return <PersonAvatar id="?" name="?" size={size} />;
  return author.kind === "bot" ? (
    <BotAvatar name={author.name} appearance={author.appearance} size={size} />
  ) : (
    <PersonAvatar {...author} size={size} />
  );
}

function safeHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

function renderMentions(text: string, names: Set<string>, keyPrefix: string): ReactNode[] {
  const parts = text.split(/(@(?:bot:)?[\p{L}\p{M}\p{N}_'-]+)/giu);
  return parts.map((part, i) =>
    part.startsWith("@") && names.has(part.slice(1).toLowerCase()) ? (
      <span
        key={`${keyPrefix}-m-${i}`}
        // One line: a long name truncates rather than breaking across lines.
        className="inline-block max-w-full truncate rounded-ds-sm bg-[color-mix(in_srgb,var(--link)_15%,transparent)] px-1 py-px align-bottom font-medium text-[var(--link)]"
      >
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/** Inline markdown (links, inline code, bold, italic, strike, bare URLs) plus @mentions. */
function renderInline(line: string, names: Set<string>, keyPrefix: string): ReactNode[] {
  const token =
    /(`[^`\n]+`|\[([^\]]+)\]\(((?:https?|concors):\/\/[^\s)]+)\)|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|\*([^*\n]+)\*|(https?:\/\/[^\s<>()]+))/g;
  const out: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = token.exec(line)) !== null) {
    if (match.index > cursor) {
      out.push(
        ...renderMentions(line.slice(cursor, match.index), names, `${keyPrefix}-t-${idx++}`),
      );
    }
    const raw = match[0];
    if (raw.startsWith("`")) {
      out.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="rounded border border-border/60 bg-muted/70 px-1 py-0.5 font-mono text-[0.86em]"
        >
          {raw.slice(1, -1)}
        </code>,
      );
    } else if (match[2] !== undefined && match[3] !== undefined) {
      const href = safeHttpUrl(match[3]);
      const session = linkedSession(match[3]);
      if (session) {
        out.push(
          <SessionLink key={`${keyPrefix}-o-${idx++}`} id={session}>
            {match[2]}
          </SessionLink>,
        );
      } else if (href) {
        out.push(
          <a
            key={`${keyPrefix}-a-${idx++}`}
            href={href}
            target="_blank"
            rel="noreferrer"
            className="text-[var(--link)] underline decoration-[var(--link)]/40 underline-offset-2 hover:decoration-[var(--link)]"
          >
            {match[2]}
          </a>,
        );
      } else {
        out.push(raw);
      }
    } else if (match[4] !== undefined) {
      out.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className="font-semibold">
          {renderMentions(match[4], names, `${keyPrefix}-bi-${idx}`)}
        </strong>,
      );
    } else if (match[5] !== undefined) {
      out.push(
        <del key={`${keyPrefix}-s-${idx++}`} className="text-muted-foreground">
          {renderMentions(match[5], names, `${keyPrefix}-si-${idx}`)}
        </del>,
      );
    } else if (match[6] !== undefined) {
      out.push(
        <em key={`${keyPrefix}-i-${idx++}`}>
          {renderMentions(match[6], names, `${keyPrefix}-ii-${idx}`)}
        </em>,
      );
    } else if (match[7] !== undefined) {
      const cleaned = match[7].replace(/[.,!?;:]+$/, "");
      const trailing = match[7].slice(cleaned.length);
      const href = safeHttpUrl(cleaned);
      if (href) {
        out.push(
          <a
            key={`${keyPrefix}-u-${idx++}`}
            href={href}
            target="_blank"
            rel="noreferrer"
            className="text-[var(--link)] underline decoration-[var(--link)]/40 underline-offset-2 hover:decoration-[var(--link)]"
          >
            {cleaned}
          </a>,
        );
        if (trailing) out.push(trailing);
      } else {
        out.push(raw);
      }
    }
    cursor = match.index + raw.length;
  }
  if (cursor < line.length) {
    out.push(...renderMentions(line.slice(cursor), names, `${keyPrefix}-e-${idx}`));
  }
  return out;
}

/** Message text rendered with Slack-style markdown (code blocks, quotes, lists, inline) and @mentions. */
export function MentionText({ text, view }: { text: string; view: TeamView }) {
  const names = new Set([
    ...view.bots.flatMap((b) => [b.name.toLowerCase(), "bot:" + b.name.toLowerCase()]),
    ...view.members.map((m) => m.name.toLowerCase().split(/\s+/)[0] ?? ""),
  ]);
  const segments = text.split(/(```[\s\S]*?```)/g);
  return (
    <div className="space-y-1.5">
      {segments.map((seg, sIdx) => {
        if (seg.startsWith("```") && seg.endsWith("```") && seg.length >= 6) {
          const inner = seg.slice(3, -3).replace(/^[a-z0-9_-]*\n/i, "");
          return (
            <pre
              key={`cb-${sIdx}`}
              className="overflow-x-auto rounded-lg border border-border/70 bg-muted/60 px-3 py-2 font-mono text-xs leading-relaxed"
            >
              <code>{inner}</code>
            </pre>
          );
        }
        const lines = seg.split("\n");
        const blocks: ReactNode[] = [];
        let i = 0;
        while (i < lines.length) {
          const line = lines[i] ?? "";
          if (!line.trim()) {
            i += 1;
            continue;
          }
          if (/^>\s?/.test(line)) {
            const quoteLines: string[] = [];
            while (i < lines.length && /^>\s?/.test(lines[i] ?? "")) {
              quoteLines.push((lines[i] ?? "").replace(/^>\s?/, ""));
              i += 1;
            }
            blocks.push(
              <blockquote
                key={`q-${sIdx}-${i}`}
                className="border-l-3 border-muted-foreground/40 pl-3 text-muted-foreground"
              >
                {quoteLines.map((ql, qi) => (
                  <p key={qi}>{renderInline(ql, names, `ql-${sIdx}-${i}-${qi}`)}</p>
                ))}
              </blockquote>,
            );
            continue;
          }
          if (/^[-*]\s+/.test(line)) {
            const items: string[] = [];
            while (i < lines.length && /^[-*]\s+/.test(lines[i] ?? "")) {
              items.push((lines[i] ?? "").replace(/^[-*]\s+/, ""));
              i += 1;
            }
            blocks.push(
              <ul key={`ul-${sIdx}-${i}`} className="list-disc space-y-0.5 pl-5">
                {items.map((it, ii) => (
                  <li key={ii}>{renderInline(it, names, `li-${sIdx}-${i}-${ii}`)}</li>
                ))}
              </ul>,
            );
            continue;
          }
          if (/^\d+\.\s+/.test(line)) {
            const items: string[] = [];
            while (i < lines.length && /^\d+\.\s+/.test(lines[i] ?? "")) {
              items.push((lines[i] ?? "").replace(/^\d+\.\s+/, ""));
              i += 1;
            }
            blocks.push(
              <ol key={`ol-${sIdx}-${i}`} className="list-decimal space-y-0.5 pl-5">
                {items.map((it, ii) => (
                  <li key={ii}>{renderInline(it, names, `oli-${sIdx}-${i}-${ii}`)}</li>
                ))}
              </ol>,
            );
            continue;
          }
          const para: string[] = [];
          while (
            i < lines.length &&
            (lines[i] ?? "").trim() &&
            !/^(>\s?|[-*]\s+|\d+\.\s+)/.test(lines[i] ?? "")
          ) {
            para.push(lines[i] ?? "");
            i += 1;
          }
          blocks.push(
            <p key={`p-${sIdx}-${i}`} className="whitespace-pre-wrap">
              {para.map((pl, pi) => (
                <span key={pi}>
                  {pi > 0 && "\n"}
                  {renderInline(pl, names, `pl-${sIdx}-${i}-${pi}`)}
                </span>
              ))}
            </p>,
          );
        }
        return (
          <div key={`seg-${sIdx}`} className="space-y-1.5">
            {blocks}
          </div>
        );
      })}
    </div>
  );
}
