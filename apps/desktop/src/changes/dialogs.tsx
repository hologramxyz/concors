import { useContext, useState } from "react";
import { ChevronDown, LoaderCircle } from "lucide-react";
import { MAX_COMMIT_MESSAGE, type GitReviewFile } from "@concors/protocol";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, fieldStack } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SplitButton, SplitButtonAction, SplitButtonMenu } from "@/components/ui/split-button";
import { Textarea } from "@/components/ui/textarea";

/** How far a commit goes on: no further, to the remote, or on to the pull request dialog. */
export type CommitThen = "commit" | "push" | "pull-request";

const THEN: Record<CommitThen, string> = {
  commit: "Commit",
  push: "Commit and push",
  "pull-request": "Commit, push and create pull request",
};

/**
 * The commit message and which files it takes. The files can be chosen only from the uncommitted
 * list (`files`); from another scope everything uncommitted is committed and the title says how many.
 */
export function CommitDialog({
  then: initial,
  files,
  count,
  subject,
  onBaseBranch,
  canPush,
  canCreatePullRequest,
  busy,
  onCancel,
  onCommit,
}: {
  then: CommitThen;
  files: readonly GitReviewFile[] | null;
  count: number;
  subject: string;
  /** On the base branch, or on none: a new branch is offered, and needed for a pull request. */
  onBaseBranch: boolean;
  canPush: boolean;
  canCreatePullRequest: boolean;
  busy: boolean;
  onCancel: () => void;
  onCommit: (
    message: string,
    paths: string[] | undefined,
    branch: string | undefined,
    then: CommitThen,
  ) => void;
}) {
  const compact = useContext(CompactLayoutContext);
  const [message, setMessage] = useState(subject);
  const [branch, setBranch] = useState("");
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [then, setThen] = useState(initial);
  const taken = files?.filter((file) => !left.has(file.path)) ?? [];
  const total = files ? taken.length : count;
  const needsBranch = then === "pull-request" && onBaseBranch && !branch.trim();
  const ready = !!message.trim() && total > 0 && !needsBranch && !busy;
  const submit = (how: CommitThen) => {
    if (!ready && how === then) return;
    onCommit(
      message.trim(),
      // A rename is both its paths: the old one alone would stay in the commit's tree.
      files && left.size
        ? taken.flatMap((file) => (file.from ? [file.from, file.path] : [file.path]))
        : undefined,
      branch.trim() || undefined,
      how,
    );
  };
  const options = (Object.keys(THEN) as CommitThen[]).filter(
    (how) => how === "commit" || (how === "push" ? canPush : canCreatePullRequest),
  );
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onCancel()}>
      <DialogContent className="overflow-hidden" aria-describedby={undefined}>
        <form
          className="flex min-h-0 flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            submit(then);
          }}
        >
          <DialogHeader>
            <DialogTitle>
              Commit {total} {total === 1 ? "file" : "files"}
            </DialogTitle>
          </DialogHeader>
          <DialogBody className={`-m-1 p-1 ${fieldStack}`}>
            <Field label="Message">
              <Textarea
                autoFocus
                required
                maxLength={MAX_COMMIT_MESSAGE}
                className="min-h-24"
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                    event.preventDefault();
                    submit(then);
                  }
                }}
              />
            </Field>
            {onBaseBranch && (
              <Field
                label="New branch"
                optional={then !== "pull-request"}
                error={needsBranch ? "A pull request needs a branch of its own" : undefined}
              >
                <Input
                  value={branch}
                  maxLength={255}
                  spellCheck={false}
                  autoCapitalize="off"
                  onChange={(event) => setBranch(event.target.value)}
                />
              </Field>
            )}
            {files && files.length > 0 && (
              <ul aria-label="Files to commit" className="m-0 flex list-none flex-col gap-ds-2 p-0">
                {files.map((file) => (
                  <li key={file.path}>
                    <label className="flex items-center gap-ds-2 text-ui">
                      <Checkbox
                        checked={!left.has(file.path)}
                        onChange={(event) => {
                          const next = new Set(left);
                          if (event.target.checked) next.delete(file.path);
                          else next.add(file.path);
                          setLeft(next);
                        }}
                      />
                      <span className="min-w-0 truncate" title={file.path}>
                        {file.path}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" size={compact ? "xl" : "md"} onClick={onCancel}>
              Cancel
            </Button>
            <SplitButton variant="default" size={compact ? "xl" : "md"}>
              <SplitButtonAction type="submit" className="flex-1" disabled={!ready}>
                {busy && <LoaderCircle className="animate-spin" />}
                {THEN[then]}
              </SplitButtonAction>
              {options.length > 1 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <SplitButtonMenu type="button" aria-label="More ways to commit" disabled={busy}>
                      <ChevronDown />
                    </SplitButtonMenu>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64">
                    {options.map((how) => (
                      <DropdownMenuItem key={how} onSelect={() => setThen(how)}>
                        {THEN[how]}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </SplitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The pull request's title and description, and whether it opens as a draft. */
export function PullRequestDialog({
  branch,
  base,
  draft: initial,
  busy,
  onCancel,
  onCreate,
}: {
  branch: string;
  base: string | null;
  draft: { title: string; body: string };
  busy: boolean;
  onCancel: () => void;
  onCreate: (title: string, body: string, draft: boolean) => void;
}) {
  const compact = useContext(CompactLayoutContext);
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [draft, setDraft] = useState(false);
  const ready = !!title.trim() && !busy;
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onCancel()}>
      <DialogContent className="overflow-hidden" aria-describedby={undefined}>
        <form
          className="flex min-h-0 flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (ready) onCreate(title.trim(), body, draft);
          }}
        >
          <DialogHeader>
            <DialogTitle>Create pull request</DialogTitle>
          </DialogHeader>
          <DialogBody className={`-m-1 p-1 ${fieldStack}`}>
            <p className="flex min-w-0 items-center gap-ds-2 text-xs text-fg-secondary">
              <span className="min-w-0 truncate rounded-ds-sm bg-fill-control px-ds-2 py-ds-1 font-mono">
                {branch}
              </span>
              {base && (
                <>
                  into
                  <span className="min-w-0 truncate rounded-ds-sm bg-fill-control px-ds-2 py-ds-1 font-mono">
                    {base}
                  </span>
                </>
              )}
            </p>
            <Field label="Title">
              <Input
                autoFocus
                required
                maxLength={256}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </Field>
            <Field label="Description" optional>
              <Textarea
                className="min-h-24"
                maxLength={65_536}
                value={body}
                onChange={(event) => setBody(event.target.value)}
              />
            </Field>
            <label className="flex items-center gap-ds-2 text-ui">
              <Checkbox checked={draft} onChange={(event) => setDraft(event.target.checked)} />
              Draft
            </label>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" size={compact ? "xl" : "md"} onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" size={compact ? "xl" : "md"} disabled={!ready}>
              {busy && <LoaderCircle className="animate-spin" />}
              Create pull request
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
