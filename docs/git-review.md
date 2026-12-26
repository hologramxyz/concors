# Reviewing and shipping a chat's changes

The daemon can say what changed in a chat's folder and commit, push and open a pull request for
it. This is the support under the review and ship screens; nothing in the apps calls it yet.

Clients send `git.request` and receive `git.result` (`packages/protocol/src/git.ts`), through
`DaemonConnection.requestGit`. A request names a project and, optionally, one of its folders and a
direct child repository of it, the same folders the file tree and pull requests accept. A folder
outside a repository answers `no-repository`.

| Request               | Does                                                                                                                                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`              | Branch, last commit, base branch, upstream with ahead and behind, uncommitted count (the rows of the uncommitted review), an unfinished merge or rebase, the GitHub repository, and whether the chat has a last turn |
| `changes`             | The changed files in one scope, with lines added and removed                                                                                                                                                         |
| `diff`                | One file's unified diff in one scope                                                                                                                                                                                 |
| `commit`              | Commits everything changed, or only the named files, optionally to a new branch                                                                                                                                      |
| `push`                | Pushes the branch to its upstream, or to the remote Git would choose, and tracks it                                                                                                                                  |
| `create-pull-request` | Opens a pull request on GitHub for the pushed branch                                                                                                                                                                 |

## Scopes

- **uncommitted**: the work tree against the last commit. New files count, ignored files do not.
- **branch**: the work tree against where the branch left its base branch, so committed and
  uncommitted work together. The base branch is the remote's default branch as Git has it locally
  (`origin/HEAD`), then `main` or `master`.
- **last-turn**: the work tree against how it was when the chat's latest turn began.

Last turn comes from Git, not from what the chat reported, so files changed by a command the agent
ran are included. The daemon records the work tree each time a chat starts a turn. Chats that share
a folder share its files: a turn's changes include what another chat or the person did meanwhile.
Only the latest turn is kept, it survives a daemon restart, and it is forgotten when the chat is
deleted. A chat with no turn since the daemon gained this answers `no-turn`.

## Reading never changes the repository

A comparison needs the work tree as a Git tree, untracked files included. The daemon builds it
with a copy of the index and writes the new objects to a folder of its own (`git-review` beside the
attachments), which only borrows the repository's objects. The repository's index, refs and
objects are left exactly as they were; a test compares them before and after. Trees made for one
request are deleted when it ends. Trees for turn starts are kept until no chat has one.

A new file larger than 5 MB, or one this user cannot read, is named as added but not read; a
tracked file that cannot be read is compared as it was last staged. Committing everything is
refused while such a file is there, and choosing other files still works. Up to 2,000 files are listed, and a
patch longer than 512 KB is cut and marked.

## Commit, push and pull request

These are Git's own, run as the person would in a terminal: hooks run, signing applies, and
nothing is forced. Git is never allowed to prompt. One repository runs one of them at a time.
A daemon that is closing starts none, and waits up to thirty seconds for one that has begun; a
host replacing it after an update waits for that. Git goes on with a slower one by itself, but a
hook that prints after the daemon has gone is stopped, and what was staged stays staged.

- **Commit** refuses with nothing to commit, with conflicted files, during a merge, rebase,
  cherry-pick or revert, and with no branch checked out unless a new branch is named. If Git
  refuses (a failing hook, no name and email), the index and the branch are put back as they were.
  Choosing a renamed file commits its old name's removal with it, whether it was renamed with
  `git mv` or only moved on disk. Pass the review's `scope` (and `sessionId`) with `paths` so a
  rename is paired the way that review showed it. Committing everything commits the files as
  they are on disk. An edit that was staged and then undone on disk is in no review, so it is
  left staged and not committed.
- **Push** uses `git push --set-upstream` to the branch's upstream, else `origin`. A remote that
  has commits this machine lacks is never overwritten: the push is refused and says to pull.
- **Create pull request** needs the branch pushed with nothing left to push, and a github.com
  remote. It uses the [GitHub token already on the machine](pull-requests.md#github-access). The
  pull request is opened against the repository pull requests are listed for, so a fork opens
  against the repository it was forked from. The base is the repository's default branch unless
  one is named. GitHub's own refusal, such as one already existing, is shown as written. The
  repository's cached pull request list is dropped, so the new one shows at once.

## Compatibility

Requires the daemon's `chat-git-review` capability; an older daemon never receives the request.
The mobile companion relays `git.request` like other workspace requests.
