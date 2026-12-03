import { Fragment, type ReactNode } from "react";

/** A message's text with each `@Name` of a member as a chip, as sent mentions look in chats. */
export function withMentions(body: string, names: readonly string[]): ReactNode[] {
  if (!names.length) return [body];
  const sorted = [...names].sort((a, b) => b.length - a.length).map(escape);
  const pattern = new RegExp(`(@(?:${sorted.join("|")}))(?![\\p{L}\\p{N}_])`, "gu");
  return body.split(pattern).map((part, index) =>
    index % 2 ? (
      <span
        key={index}
        data-mention={part.slice(1)}
        className="inline-flex h-[20px] items-center rounded-sm bg-muted px-[4px] font-medium whitespace-nowrap"
      >
        {part}
      </span>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
