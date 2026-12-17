/** The attention pill of a chat that waits for the person, in its popup. */
export function NeedsYouPill() {
  return (
    <span
      data-needs-you-pill=""
      className="inline-flex h-ds-5 shrink-0 items-center rounded-ds-pill bg-attention px-ds-2 text-xs font-medium whitespace-nowrap text-on-attention"
    >
      Needs you
    </span>
  );
}
