# Teams pilot

Teams is available only to designated pilot admins. Sign in to Concors with the approved GitHub account. Connecting a repository or receiving an invitation cannot enable the pilot. Other users keep Workspaces, Pull requests and personal Artifacts. The server setup guide in `concors-server/docs/managed-team-pilot.md` covers the GitHub sign-in list and manual credit grants.

For pilot admins, the sidebar has **Tasks**, **Pull requests** and **Artifacts**, then **Bots**, **Channels**, **Direct messages** and **Workspaces**. Use the account menu to invite people or manage the team. Check personal bot credits in **Settings → Usage**. Open `/?view=teams` to get to Teams with your machine offline.

1. Create a team in **Settings → Team**, or with **Create a team** in the account menu. Anyone on the team can invite from **Settings → Team → Members**: **Invite** copies a message with a single-use code, good for 30 days, to send however you like. The recipient signs in with their pilot account and enters the code on **Tasks** (or in **Settings → Team**). Add their email and the invitation also shows up for them when they sign in with it. Pending invites can be copied again or revoked.
2. Use **+** by **Direct messages** to message a person, **Bots** to set up an assistant, or **Channels** to create a shared space. Choose private for a limited audience. Only the team owner can change visibility afterward. Human messages use no bot credits. If Maya and a bot share a name, type `@Maya` to reach the person or pick `@bot:maya` to ask the bot. Use the channel settings to choose which activity marks the room unread on this device.
3. A message sends at once, and each agent you mention answers in the background. An agent works in steps: it uses its tools (the board, tasks, pull requests, notes and links, and your workspace when you picked one), looks at what they returned, and carries on until it has an answer, within 12 steps, 2 minutes and its credit reservation. What it made appears as small links under its reply: a task and its stage, a pull request, a note or a preview link. Open a task to edit the title, description or assignee. Change its status there or drag it to another stage. On a phone, Tasks opens as a list.
4. To work on code, pick **Bot workspace** before sending a request. The default gives a bot access to team tools alone. A selected workspace lets a bot start or follow up on coding sessions, read a session, or request a pull request review. These operations use your machine and accounts. The action card and its **Result** are private to you. Read results can inform a bot’s reply in the room. A merge always requires **Confirm merge**.
5. Requests run while Concors is open on the machine you asked from, on any screen. A request that has waited more than 15 minutes is not run by itself; its line offers **Run now** instead. Workspace tab names and pane identifiers go to managed inference only with messages where you picked a workspace.
6. **Artifacts** lists **Yours**, the previews your workspaces are serving on this machine, which you can open, copy, rename or stop. It also lists what the team’s agents shared, under **From the team**. Anything else listening on the machine is a click away.
7. **Pull requests** is the app’s own page, grouped by the projects in your workspaces.

Managed inference spends the prompting person’s prepaid balance. Each addressed agent reserves up to $0.25, then charges the provider-reported cost plus 10%, rounded up to a microdollar and capped at that reservation. Unused credit is returned. Local coding uses the subscription configured on the sender’s machine. New balances start at zero. Each bot needs $0.25 available, including for a follow-up. Ask the pilot operator for a grant. There is no self-service checkout.

## Try the board with a bot

Ask a bot to find tasks in review, summarize earlier messages, read a shared note, or assign a task to a teammate. Tasks and published notes are visible to the whole team even when you ask from a DM. Suggestions in an empty bot conversation fill the composer so you can review before sending.

Managed bots can use `concors_kanban` directly. A coding session started by a team bot gets the same tool through Concors MCP. Keep the original app open with the same user and team active. The connection can reconnect, but the binding is in memory and ends when you close the app. A personal session has no implicit access to a team board. If a write times out, check the board before retrying.

## Pilot verification

The first team trial needs both pull requests, the migrated control plane, a managed model from the server’s catalog and two designated admins with test credits. Start with two team members on separate machines, the second joining with an invite code. Have the second member ask the first member’s agent to start a session, share a preview, move a task and review a test PR. Check both balances, where the session ran and who can see its result. Merge a throwaway PR through an agent, then repeat the pass on a phone.

The repeatable browser acceptance test runs the real control-plane routes, PostgreSQL, two desktop clients and two independent daemons. Managed inference and coding harnesses use fixtures. It creates disposable identities, credits and workspaces. With dependencies installed in both checkouts, point to the control-plane checkout and a dedicated test database, then run:

```sh
CONCORS_TEAM_SERVER_DIR=/path/to/concors-server \
TEST_TEAM_DATABASE_URL=postgresql://localhost/concors_team_test \
pnpm exec playwright test e2e/managed-team.spec.ts
```
