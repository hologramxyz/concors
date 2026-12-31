import type { TeamTask } from "@concors/api-client";
import { agentProviderName, type AgentInfo, type AgentPending } from "@concors/protocol";

/**
 * How one bot task reads, for one person at one moment: its status, the line under its name and
 * the one thing to do next. The server says what everyone may know. For its host, this app adds
 * what it can see of their own chat: the question it asks and its real error.
 */
export type TaskAction =
  | "reply"
  | "review"
  | "resume"
  | "run"
  | "retry"
  | "sign-in"
  | "usage"
  | "machines"
  | "bot-settings";

export interface TaskLook {
  status: TeamTask["status"];
  label: string;
  line: string;
  /** Something to read, such as a result or an error, rather than what goes on now. */
  told: boolean;
  spinning: boolean;
  step?: string | undefined;
  /** The next step first. The second, when there is one, is to try again after it. */
  actions: TaskAction[];
}

export const taskLabels: Record<TeamTask["status"], string> = {
  working: "Working",
  needs_input: "Needs you",
  waiting: "Waiting",
  paused: "Paused",
  done: "Done",
  stuck: "Stuck",
  stopped: "Stopped",
};
export const taskEnded = ({ status }: Pick<TeamTask, "status">) =>
  status === "done" || status === "stuck" || status === "stopped";

/** Whether what its chat asks now is still the task's to answer. */
export const taskLive = ({ status }: Pick<TeamTask, "status">) =>
  status === "working" || status === "needs_input";

const unended = (line: string) => line.replace(/\.$/, "");
/** The first thing an agent wrote, without the marks it formats with. */
const firstLine = (text: string | null | undefined) =>
  text
    ?.split("\n")
    .map((line) =>
      line
        .replace(/^[\s>#*-]+/, "")
        .replace(/\*\*|`/g, "")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .trim(),
    )
    .find(Boolean);

/** The one plain question a typed reply can answer. Anything else is answered in its chat. */
export function typedQuestion(agent: Pick<AgentInfo, "pending"> | undefined) {
  const [pending, ...more] = agent?.pending ?? [];
  const [question, ...others] = pending?.questions ?? [];
  if (!pending || !question || more.length || others.length) return undefined;
  if (pending.kind !== "questions" || pending.elicitation || question.isSecret) return undefined;
  // A choice that takes no other answer needs its buttons.
  if (question.options?.length && question.allowOther === false) return undefined;
  return { pending, question };
}

const asks = (pending: AgentPending | undefined) =>
  pending?.kind === "questions" ? pending.questions[0]?.question : undefined;

export function taskLook(
  task: TeamTask,
  {
    mine,
    host,
    agent,
    machine = task.machineName ?? undefined,
    runnable = false,
    ownsBot = false,
    finishing = false,
  }: {
    mine: boolean;
    /** The first name of whoever asked for it. */
    host: string;
    /** Their coding chat, when this app is connected to its machine. */
    agent?: AgentInfo | undefined;
    machine?: string | undefined;
    /** Whether this app can start what waits for approval. */
    runnable?: boolean;
    ownsBot?: boolean;
    /** Whether a turn it was on when it was stopped or paused has not ended yet. */
    finishing?: boolean;
  },
): TaskLook {
  const look = (
    status: TeamTask["status"],
    line: string,
    actions: TaskAction[] = [],
    told = status === "done" || status === "stuck" || status === "needs_input",
  ): TaskLook => ({
    status,
    label: taskLabels[status],
    line: told ? line : unended(line),
    told,
    spinning: status === "working",
    step:
      status === "working" && task.step ? `Step ${task.step.now} of ${task.step.total}` : undefined,
    actions: mine ? actions : [],
  });
  const live = taskLive(task);
  const pending = live ? agent?.pending[0] : undefined;
  if (pending || (live && agent?.status === "needs_input"))
    return typedQuestion(agent)
      ? look("needs_input", asks(pending) ?? "", ["reply"])
      : look("needs_input", asks(pending) ?? pending?.title ?? "It needs your answer.", ["review"]);
  // This app is connected to the chat, so its machine is there whatever the server last heard.
  if (task.offline && !agent)
    return look(
      "stuck",
      mine
        ? `${machine ?? "The machine"} is offline. The task continues when it reconnects.`
        : `${host}’s machine is offline. The task continues when it reconnects.`,
      ["machines"],
    );
  // Stop and Pause reach the turn only from an app connected to its machine. From anywhere else it
  // runs to its end, so nothing says it stopped until it has.
  if (finishing && (task.status === "stopped" || task.status === "paused"))
    return {
      ...look(task.status, "Finishing what it was already doing"),
      label: task.status === "stopped" ? "Stopping" : "Pausing",
      actions: mine && task.status === "paused" ? ["resume"] : [],
    };
  switch (task.status) {
    case "needs_input":
      // The answer has reached the chat and the server has not heard yet.
      if (agent?.status === "working") return look("working", "Continuing");
      if (!mine) return look("needs_input", `Waiting for ${host}.`, [], false);
      return task.waiting === "question"
        ? look("needs_input", "It has a question for you.", ["review"])
        : task.waiting === "approval"
          ? look("needs_input", "It needs your approval.", ["review"])
          : look("needs_input", task.progress, ["resume"]);
    case "waiting":
      if (task.waiting === "machine")
        return look(
          "waiting",
          mine ? "Waiting for the machine you asked from" : `Waiting for ${host}’s machine`,
        );
      if (task.waiting === "approval")
        return look("waiting", "Waiting for approval", runnable ? ["run"] : []);
      return look("waiting", task.progress, ["resume"]);
    case "paused":
      return look("paused", task.progress, ["resume"]);
    case "done":
      return look("done", firstLine(task.detail) ?? unended(task.progress));
    case "stuck":
      return stuck();
    default:
      return look(task.status, task.progress);
  }

  function stuck() {
    const coding = task.provider ? agentProviderName(task.provider) : "The coding agent";
    switch (task.error) {
      case "signed_out":
        return look(
          "stuck",
          mine
            ? `${coding} is signed out${machine ? ` on ${machine.replace(/^This /, "this ")}. Sign in there` : ". Sign in"}, then try again.`
            : `${coding} is signed out. ${host} needs to sign in.`,
          ["sign-in", "retry"],
        );
      case "credits":
        return look("stuck", mine ? task.progress : `${host} is out of bot credits.`, [
          "usage",
          "retry",
        ]);
      case "model_unavailable":
        // The chat has a model of its own, which is changed in the chat.
        if (task.sessions?.length)
          return look("stuck", "This model is unavailable. Choose another model in the chat.", [
            "review",
            "retry",
          ]);
        return look("stuck", task.progress, ownsBot ? ["bot-settings", "retry"] : ["retry"]);
      case "failed": {
        // An exit code is already the reason. Otherwise only its host reads what the agent said.
        const reason = /code \d/.test(task.progress) ? undefined : firstLine(task.detail);
        return look("stuck", reason ?? task.progress, ["retry"]);
      }
      case "access":
        return look("stuck", task.progress);
      default:
        return look("stuck", task.progress, ["retry"]);
    }
  }
}

/**
 * The task a thread is about: `selected`, which is the one a reply was started under or whose Reply
 * was pressed. Otherwise the one still going, or else the latest. The server's own rule.
 */
export function threadTask(tasks: Iterable<TeamTask>, threadId: string, selected?: string) {
  return [...tasks]
    .filter((task) => task.threadId === threadId)
    .sort(
      (a, b) =>
        Number(b.id === selected) - Number(a.id === selected) ||
        Number(taskEnded(a)) - Number(taskEnded(b)) ||
        Date.parse(b.createdAt) - Date.parse(a.createdAt),
    )[0];
}
