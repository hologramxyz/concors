# Teams pilot

Open **Teams** in the sidebar while signed in. The browser link `/?view=teams` also opens Teams when your machine is offline. Create a team and invite another person using their verified Concors email. They accept the invitation in **Teams**. Each person selects their own machine in the existing switcher.

The team takes the top of the sidebar: the team’s name opens its settings, then **Tasks**, **Pull requests** and **Artifacts**, then **Direct messages** and **Channels**. A conversation with something you have not read is in bold with a dot.

1. Choose **+** next to **Direct messages** to message a teammate, or create a bot in team settings with **New bot**. Give the bot a name, a job and a managed model. Its owner can change the model or who may message it.
2. Choose **+** next to **Channels** and add the people and bots who belong there. Anyone in a channel can mention its bots with `@`. Messages between people do not use credits.
3. Your message is sent at once. Each mentioned bot answers in the background while “@bot is working” shows in the room. What a bot did arrives with its reply as cards: a task with its stage, a pull request, a note or preview, and anything it asked your machine to do. Anyone on the team can also add tasks on **Tasks** and drag them between stages; the board has a list view too. Existing local sessions stay in Workspaces. Preview links keep the hosting service’s network and sign-in requirements.
4. To have a bot work on code, choose one of your workspaces in the composer (**No workspace** by default) and mention the bot. The choice applies to that message. Its tab names and pane identifiers go to managed inference for that request. The bot’s request is bound to you and the machine you sent from; nobody else sees or runs it. Opening tabs, splitting panes and reading a session run on their own in the window you sent from. Starting a session, following up, reviewing, merging and interrupting wait on the card for **Run on my machine**.
5. **Review merge** reads the pull request on your machine and shows the commit, branch and size; **Merge** merges only that commit and stops if the pull request has moved. The room gets a short receipt such as “Done on Sam’s machine: started codex session “QA”.” The result stays on your card, marked as visible only to you, until you choose **Use in message**. If the client closes after claiming an action, check the machine before asking again.

Managed inference spends the prompting person’s prepaid balance. Each addressed bot reserves up to $0.25, then charges the provider-reported cost plus 10%, rounded up to a microdollar and capped at that reservation. Unused credit is returned. Local coding uses the subscription configured on the sender’s machine. Credit checkout is on desktop.

## Pilot week ending December 11

The first team trial needs both pull requests, the migrated control plane, an enabled tool-capable managed model and Stripe test checkout. Start with two team members on separate machines. Have the second member invoke the first member’s bot, share a preview, move a task and review a test PR. Check both balances, the session’s location and the visibility of its results. Exercise merge confirmation on a throwaway PR and use a phone for a second pass.

The repeatable browser acceptance test runs the real control-plane routes, PostgreSQL, two desktop clients and two independent daemons. Managed inference and coding harnesses use fixtures. It creates disposable identities, credits and workspaces. With dependencies installed in both checkouts, point to the control-plane checkout and a dedicated test database, then run:

```sh
CONCORS_TEAM_SERVER_DIR=/path/to/concors-server \
TEST_TEAM_DATABASE_URL=postgresql://localhost/concors_team_test \
pnpm exec playwright test e2e/managed-team.spec.ts
```
