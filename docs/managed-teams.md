# Teams pilot

Teams live in **Settings → Team**. Open it from the account menu with **Create a team** or **Invite people**. Create a team there and invite people by the email they use to sign in to Concors. An invited person sees **Join** in their sidebar and accepts in the same place. That page also lists members, bots and your bot credits. Each person keeps working on their own machines.

Once you are in a team, **Tasks** and **Artifacts** sit beside **Supervisor**, **Pull requests**, **Schedules** and **Webhooks**. **Direct messages** and **Channels** follow, above **Workspaces**. A conversation you have not read is shown in bold with a dot. **Pull requests** is the app’s own page, grouped by the projects in your workspaces. The browser link `/?view=teams` opens Teams even when your machine is offline.

1. Make a bot in **Settings → Team** with **New bot**, or with **New bot** in the new-message dialog. Give it a name, a job and a managed model. Its owner can later change the model and choose who may message it.
2. Choose **+** next to **Direct messages** to message a teammate or a bot. Choose **+** next to **Channels** to make a channel with people and bots. Anyone in a channel can mention its bots with `@`. Messages between people use no credits.
3. A message sends at once, and each bot you mention answers in the background. What a bot made appears as small links under its reply: a task and its stage, a pull request, a note or a preview link. Anyone on the team can also add tasks on **Tasks** and drag them between stages. On a phone, Tasks opens as a list.
4. For a bot to work on code, pick one of your workspaces in the composer. The choice is remembered for that machine. Then mention the bot. Whatever it asks of your machine runs there by itself, with your accounts. That includes opening a tab, starting or following up a coding session, reviewing or merging a pull request, and reading a session. The room sees only the bot’s reply. You get one quiet line, visible only to you, showing the work and whether it ran. **Result** shows what came back, and **Use in message** shares it. A merge goes through at the head your machine reads.
5. Requests run while Concors is open on the machine you asked from, on any screen. A request that has waited more than 15 minutes is not run by itself; its line offers **Run now**. Workspace tab names and pane identifiers are sent to managed inference only with messages where you picked a workspace.

Managed inference spends the prompting person’s prepaid balance. Each addressed bot reserves up to $0.25, then charges the provider-reported cost plus 10%, rounded up to a microdollar and capped at that reservation. Unused credit is returned. Local coding uses the subscription configured on the sender’s machine. Credit checkout is on desktop.

## Pilot week ending December 11

The first team trial needs both pull requests, the migrated control plane, an enabled tool-capable managed model and Stripe test checkout. Start with two team members on separate machines. Have the second member ask the first member’s bot to start a session, share a preview, move a task and review a test PR. Check both balances, where the session ran and who can see its result. Merge a throwaway PR through a bot, then repeat the pass on a phone.

The repeatable browser acceptance test runs the real control-plane routes, PostgreSQL, two desktop clients and two independent daemons. Managed inference and coding harnesses use fixtures. It creates disposable identities, credits and workspaces. With dependencies installed in both checkouts, point to the control-plane checkout and a dedicated test database, then run:

```sh
CONCORS_TEAM_SERVER_DIR=/path/to/concors-server \
TEST_TEAM_DATABASE_URL=postgresql://localhost/concors_team_test \
pnpm exec playwright test e2e/managed-team.spec.ts
```
