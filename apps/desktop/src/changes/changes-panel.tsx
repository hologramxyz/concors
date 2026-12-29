import { useContext, useState } from "react";
import type { AgentInfo, GitReviewScope } from "@concors/protocol";
import { useFleet } from "@/machines/fleet-context";
import { taskOperation } from "@/personal/task-operation";
import { usePullRequests } from "@/pull-requests/use-pull-requests";
import { openExternal } from "@/tauri";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { ChangesView } from "./changes-view";
import { setDraftComments, useDraftComments } from "./drafts";
import { useGitReview } from "./use-git-review";

/** Pull requests created here, until the pull request list has them: by chat. */
const created = new Map<
  string,
  { repository: string; branch: string; number: number; url: string }
>();

/**
 * A chat's Changes panel, wired to its machine: Git through `requestGit`, comments to the chat's
 * agent, and the branch's open pull request from the list the Pull requests page keeps.
 */
export function ChangesPanel({ agent, onClose }: { agent: AgentInfo; onClose: () => void }) {
  const connection = useContext(TerminalConnectionContext);
  const fleet = useFleet();
  const [scope, setScope] = useState<GitReviewScope>("uncommitted");
  const comments = useDraftComments(agent.id);
  const review = useGitReview(
    { projectId: agent.projectId, directory: agent.directory, sessionId: agent.id },
    scope,
    true,
    `${agent.status}:${agent.turnId ?? ""}`,
  );
  const [, setCreated] = useState(0);
  const listed = usePullRequests(connection?.workspace ?? null);
  const { state } = review;
  const mine = created.get(agent.id);
  let pullRequest: { number: number; url: string } | null =
    mine && mine.repository === state?.gitHub && mine.branch === state.branch ? mine : null;
  if (state?.gitHub && state.branch)
    for (const workspace of listed.workspaces.values())
      for (const repository of workspace.repositories)
        if (repository.name === state.gitHub)
          pullRequest =
            repository.pullRequests.find((item) => item.branch === state.branch) ?? pullRequest;
  return (
    <ChangesView
      review={review}
      scope={scope}
      onScope={setScope}
      comments={comments}
      onComments={(next) => setDraftComments(agent.id, next)}
      pullRequest={pullRequest}
      subject={agent.name}
      onSend={async (text) => {
        if (!connection) throw new Error("Machine is disconnected");
        const result = await connection.requestAgent(
          taskOperation(agent, text, "queue"),
          crypto.randomUUID(),
        );
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
      }}
      onPullRequestCreated={(made) => {
        created.set(agent.id, { ...made, branch: state?.branch ?? "" });
        setCreated((count) => count + 1);
        listed.refresh();
      }}
      onOpenPullRequest={() => {
        if (!pullRequest) return;
        const source = fleet?.sources.find(
          (item) =>
            !!connection?.workspace &&
            item.connection.workspace?.epoch === connection.workspace.epoch,
        );
        if (fleet && source && state?.gitHub)
          fleet.visit(source.host, {
            kind: "pull-requests",
            number: pullRequest.number,
            projectId: agent.projectId,
            repository: state.gitHub,
          });
        else void openExternal(pullRequest.url).catch(() => undefined);
      }}
      onClose={onClose}
    />
  );
}
