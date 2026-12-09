# Teams pilot

The sidebar follows the agreed layout. At the top are **Tasks**, **Pull requests** and **Artifacts**, then **Agents** and **Channels**, then your **Workspaces**. Your name and team are at the foot of the sidebar; that menu lists the team’s members and offers **Invite people** and **Team settings and billing**. **Settings → Team** holds the team, its members and invites, its agents and your agent credits. **Settings** also holds **Schedules** and **Webhooks**. Supervisor is gone from the app, as the team’s agents took its place. Signed in, the app opens on **Tasks**. The browser link `/?view=teams` opens Teams even when your machine is offline.

1. Create a team in **Settings → Team**, or with **Create a team** in the account menu. Anyone on the team can invite from **Settings → Team → Members**: **Invite** copies a message with a single-use code, good for 30 days, to send however you like. The person needs no Concors account first: they get the app, sign in with any email, and enter the code on **Tasks** (or in **Settings → Team**). Add their email and the invitation also shows up for them when they sign in with it. Pending invites can be copied again or revoked.
2. Choose **+** next to **Agents** to make one. Give it a name, a job and a managed model, and choose who else may message it. Each agent in the list opens a direct message with it. Choose **+** next to **Channels** to start a channel with people and agents. Anyone in a channel can mention its agents with `@`. Messages between people use no credits.
3. A message sends at once, and each agent you mention answers in the background. An agent works in steps: it uses its tools (the board, tasks, pull requests, notes and links, and your workspace when you picked one), looks at what they returned, and carries on until it has an answer, within 8 steps, 2 minutes and its credit reservation. What it made appears as small links under its reply: a task and its stage, a pull request, a note or a preview link. Anyone on the team can also add tasks on **Tasks** and drag them between stages. On a phone, Tasks opens as a list.
4. For an agent to work on code, pick one of your workspaces in the composer. The choice is remembered for that machine. Then mention the agent. Whatever it asks of your machine runs there by itself, with your accounts. That includes opening a tab, starting or following up a coding session, reviewing or merging a pull request, and reading a session. The room sees only the agent’s reply. You get one quiet line, visible only to you, showing the work and whether it ran, and **Result** shows what came back. When the agent asked to read a session or a pull request, what your machine read goes back to it, and it answers from that in a follow-up reply. A merge goes through at the head your machine reads.
5. Requests run while Concors is open on the machine you asked from, on any screen. A request that has waited more than 15 minutes is not run by itself; its line offers **Run now** instead. Workspace tab names and pane identifiers go to managed inference only with messages where you picked a workspace.
6. **Artifacts** lists **Yours**, the previews your workspaces are serving on this machine, which you can open, copy, rename or stop. It also lists what the team’s agents shared, under **From the team**. Anything else listening on the machine is a click away.
7. **Pull requests** is the app’s own page, grouped by the projects in your workspaces.

Managed inference spends the prompting person’s prepaid balance. Each addressed agent reserves up to $0.25, then charges the provider-reported cost plus 10%, rounded up to a microdollar and capped at that reservation. Unused credit is returned. Local coding uses the subscription configured on the sender’s machine. Credit checkout is on desktop.

## Pilot week ending December 11

The first team trial needs both pull requests, the migrated control plane, a managed model from the server’s catalog and Stripe test checkout. Start with two team members on separate machines, the second joining with an invite code. Have the second member ask the first member’s agent to start a session, share a preview, move a task and review a test PR. Check both balances, where the session ran and who can see its result. Merge a throwaway PR through an agent, then repeat the pass on a phone.

The repeatable browser acceptance test runs the real control-plane routes, PostgreSQL, two desktop clients and two independent daemons. Managed inference and coding harnesses use fixtures. It creates disposable identities, credits and workspaces. With dependencies installed in both checkouts, point to the control-plane checkout and a dedicated test database, then run:

```sh
CONCORS_TEAM_SERVER_DIR=/path/to/concors-server \
TEST_TEAM_DATABASE_URL=postgresql://localhost/concors_team_test \
pnpm exec playwright test e2e/managed-team.spec.ts
```
