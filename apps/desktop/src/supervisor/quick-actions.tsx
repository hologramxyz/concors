import {
  BookOpen,
  Bug,
  ChevronRight,
  Columns2,
  FileText,
  FlaskConical,
  GitCompare,
  GitPullRequest,
  ListChecks,
  MessageSquarePlus,
  NotebookPen,
  Pencil,
  Ruler,
  ScrollText,
  SearchCheck,
  SunMoon,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { botRole, type BotRole } from "./bot-roles";

interface Action {
  text: string;
  icon: LucideIcon;
}

const ACTIONS: Record<BotRole | "Supervisor", Action[]> = {
  Engineer: [
    { text: "Fix a bug", icon: Bug },
    { text: "Build a small feature", icon: Wrench },
    { text: "Add tests for a file", icon: FlaskConical },
  ],
  Designer: [
    { text: "Check a screen in light and dark", icon: SunMoon },
    { text: "Find spacing and alignment slips", icon: Ruler },
    { text: "Compare a screen with the design rules", icon: Columns2 },
  ],
  Reviewer: [
    { text: "Review the latest changes", icon: GitCompare },
    { text: "Check a pull request", icon: GitPullRequest },
    { text: "Look for missing tests", icon: SearchCheck },
  ],
  Writer: [
    { text: "Update the README", icon: FileText },
    { text: "Draft release notes", icon: NotebookPen },
    { text: "Document a feature", icon: BookOpen },
  ],
  Supervisor: [
    { text: "See what needs me", icon: ListChecks },
    { text: "Start a chat in a workspace", icon: MessageSquarePlus },
    { text: "Summarise what my chats did today", icon: ScrollText },
  ],
};

/**
 * Under an empty bot chat's welcome: a few starts for its role, then "Type your own". Each puts its
 * words in the composer for the person to finish and send; none sends anything. Drawn as menu rows.
 */
export function QuickActions({
  supervisor,
  role,
  onPick,
}: {
  /** The original Supervisor, which has its own starts. */
  supervisor: boolean;
  role: string | undefined;
  /** Puts the text in the composer and focuses it; null only focuses it. */
  onPick: (text: string | null) => void;
}) {
  const known = supervisor ? "Supervisor" : botRole(role);
  const actions = known ? ACTIONS[known] : [];
  const row = (key: string, label: string, Icon: LucideIcon, text: string | null) => (
    <li key={key}>
      <button
        type="button"
        data-quick-action={label}
        onClick={() => onPick(text)}
        className="flex w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-sm outline-hidden select-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground"
      >
        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
    </li>
  );
  return (
    <ul aria-label="Quick actions" className="-mx-1.5 mt-3 text-left">
      {actions.map((action) => row(action.text, action.text, action.icon, action.text))}
      {row("own", "Type your own", Pencil, null)}
    </ul>
  );
}
