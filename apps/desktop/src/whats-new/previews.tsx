import type { ReactNode } from "react";
import { Check, Folder, LayoutDashboard, PanelsTopLeft, Sparkles } from "lucide-react";

import { ConversationHistory } from "@/agents/conversation-history";
import { TurnActivity } from "@/agents/turn-activity";
import type { TimelineEntry } from "@/agents/thinking";
import { Badge } from "@/components/ui/badge";
import { PaneProfileIcon } from "@/workspace/profile-icon";

function MiniWindow({
  title,
  icon,
  children,
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-[76%] w-[89%] flex-col overflow-hidden rounded-xl border border-input bg-background text-[11px] shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b bg-card px-3 font-medium [&_svg]:size-3.5">
        {icon}
        {title}
      </div>
      {children}
    </div>
  );
}

function Prompt({ children }: { children: ReactNode }) {
  return <p className="mb-2 rounded-md border bg-card px-2 py-1.5 text-foreground">{children}</p>;
}

function SplitPanes() {
  return (
    <MiniWindow title="concors / Update walkthrough" icon={<Folder />}>
      <div className="grid min-h-36 flex-1 grid-cols-2 divide-x">
        <div className="min-w-0">
          <div className="flex h-7 items-center gap-2 border-b px-2 text-muted-foreground [&_svg]:size-3">
            <PaneProfileIcon profile="chat" /> Agent chat
          </div>
          <div className="p-2 text-muted-foreground">
            <Prompt>Check the desktop build.</Prompt>
            The workspace tests pass. You can inspect the output beside this chat.
          </div>
        </div>
        <div className="min-w-0 ring-1 ring-[color:var(--link)]/25 ring-inset">
          <div className="flex h-7 items-center gap-2 border-b px-2 text-muted-foreground [&_svg]:size-3">
            <PaneProfileIcon profile="shell" /> Terminal
            <PanelsTopLeft className="ml-auto" aria-hidden="true" />
          </div>
          <div className="space-y-3 p-2 font-mono">
            <p>
              <span className="text-success">❯</span> pnpm test
            </p>
            <p className="text-muted-foreground">
              <span className="text-success">✓</span> Workspace tests passed
            </p>
          </div>
        </div>
      </div>
    </MiniWindow>
  );
}

function SupervisorPreview() {
  const sessions = [
    {
      name: "Review auth changes",
      project: "concors",
      status: "Needs input",
      color: "text-warning",
    },
    {
      name: "Run workspace tests",
      project: "concors",
      status: "Working",
      color: "text-muted-foreground",
    },
    { name: "Update release notes", project: "concors-web", status: "Done", color: "text-success" },
  ];
  return (
    <MiniWindow title="Supervisor" icon={<LayoutDashboard />}>
      <div className="space-y-1.5 p-2">
        {sessions.map(({ name, project, status, color }) => (
          <div key={name} className="flex items-center gap-2 rounded-md border px-2 py-1">
            <span className="min-w-0 flex-1 truncate">
              <span className="block font-medium">{name}</span>
              <span className="text-[10px] text-muted-foreground">{project}</span>
            </span>
            <Badge variant="outline" className={color}>
              {status}
            </Badge>
          </div>
        ))}
      </div>
    </MiniWindow>
  );
}

const history = new ConversationHistory(() => Promise.reject(new Error("Preview has no history")));
function readStep(path: string, position: number): TimelineEntry {
  return {
    id: `preview-read-${position}`,
    sessionId: "00000000-0000-4000-8000-000000000002",
    turnId: "preview-turn",
    position,
    revision: 0,
    kind: "tool",
    title: "Read",
    text: path,
    detail: "",
    status: "completed",
    createdAt: "2026-01-01T00:00:00Z",
    presentation: { type: "files", fileOperation: "read", files: [{ path, diff: "" }] },
    quiet: true,
  };
}
const quietSteps = ["App.tsx", "setup.tsx", "dialog.tsx"].map(readStep);
const quietGroup = { ...readStep("App.tsx", 0), id: "whats-new-activity" };

function QuietSteps() {
  return (
    <MiniWindow title="Agent chat" icon={<PaneProfileIcon profile="chat" />}>
      <div className="space-y-2 p-2 text-muted-foreground">
        <Prompt>Where should the walkthrough open?</Prompt>
        <p>I’ll check the app’s startup and setup flow.</p>
        <div className="rounded-md border bg-card px-2 py-1">
          <TurnActivity
            item={quietGroup}
            history={history}
            rows={quietSteps}
            duration="3s"
            renderRow={(item) => (
              <p key={item.id} className="font-mono text-[11px]">
                Read {item.text}
              </p>
            )}
          />
        </div>
        <p className="flex items-center gap-1">
          <Check className="size-3 text-success" aria-hidden="true" /> Open it once the workspace is
          ready.
        </p>
      </div>
    </MiniWindow>
  );
}

const previews = new Map<string, ReactNode>([
  ["split-panes", <SplitPanes />],
  ["supervisor", <SupervisorPreview />],
  ["quiet-steps", <QuietSteps />],
]);

export function HighlightPreview({ demo, title }: { demo?: string | undefined; title: string }) {
  const preview = demo ? previews.get(demo) : undefined;
  return (
    <div className="grid aspect-video min-h-[170px] place-items-center overflow-auto rounded-xl border bg-background bg-[radial-gradient(ellipse_at_bottom,color-mix(in_srgb,var(--link)_11%,transparent),transparent_68%)] py-2">
      {preview ?? (
        <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 text-ui font-medium">
          <Sparkles className="size-5 shrink-0 text-[color:var(--link)]" aria-hidden="true" />
          {title}
        </div>
      )}
    </div>
  );
}
