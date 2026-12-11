import type { ReactNode } from "react";

/** The frame every Foundations page shares: a title, a line saying what it is, the content. */
export function Page({
  title,
  lead,
  children,
}: {
  title: string;
  lead: string;
  children: ReactNode;
}) {
  return (
    <article className="flex w-[880px] max-w-full flex-col gap-ds-6 bg-surface p-ds-8 text-fg-primary">
      <header className="flex flex-col gap-ds-1">
        <h1 className="text-base font-semibold">{title}</h1>
        <p className="text-[length:var(--text-ui)] text-fg-secondary">{lead}</p>
      </header>
      {children}
    </article>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-ds-3">
      <h2 className="text-[length:var(--text-ui)] font-semibold">{title}</h2>
      {children}
    </section>
  );
}
