# Teams pilot

Open **Teams** in the sidebar while signed in. The browser link `/?view=teams` also opens Teams when your machine is offline. Create a team and invite another person using their verified Concors email. They accept the invitation in **Teams**. Each person selects their own machine in the existing switcher.

1. Under **Direct messages**, start a human DM or choose **New bot**. Give the bot a name, a job and a managed model. Its owner can change the model or direct-message access in team settings.
2. Create a channel and add the people and bots who belong there. Channel members can mention any bot in that channel. A bot’s direct-message access is set separately. Messages between people do not consume credits.
3. Ask the bot to create a task, move it to review, publish a note, share an HTTPS preview or share a GitHub PR. The board tracks those explicit tasks. Existing local sessions stay in Workspaces. The team only sees artifacts and PRs someone publishes. Preview links retain the hosting service’s network and authentication requirements.
4. To delegate coding work, select a personal workspace in the composer and mention the bot. That selection applies to one message. Its tab names and pane identifiers go to managed inference for that request. Concors binds the action to the signed-in sender and their selected machine. When the conversation is open, the client runs matching actions through that machine’s normal daemon and coding harness. If an action is pending, the sender can reopen the room on that machine to run it.
5. PR merges require confirmation against the expected head commit. A review starts a personal coding session. The channel receives a short execution receipt. Local replies and PR details stay with the sender, who can choose **Use in message** to share an excerpt. If the client closes after claiming an action, check the machine before issuing a fresh request.

Managed inference spends the prompting person’s prepaid balance. Each addressed bot reserves up to $0.25, then charges the provider-reported cost plus 10%, rounded up to a microdollar and capped at that reservation. Unused credit is returned. Local coding uses the subscription configured on the sender’s machine. Credit checkout is on desktop.

## Pilot week ending December 11

The first team trial needs both pull requests, the migrated control plane, an enabled tool-capable managed model and Stripe test checkout. Start with two team members on separate machines. Have the second member invoke the first member’s bot, share a preview, move a task and review a test PR. Check both balances, the session’s location and the visibility of its results. Exercise merge confirmation on a throwaway PR and use a phone for a second pass.

The repeatable browser acceptance test runs the real control-plane routes, PostgreSQL, two desktop clients and two independent daemons. Managed inference and coding harnesses use fixtures. It creates disposable identities, credits and workspaces. With dependencies installed in both checkouts, point to the control-plane checkout and a dedicated test database, then run:

```sh
CONCORS_TEAM_SERVER_DIR=/path/to/concors-server \
TEST_TEAM_DATABASE_URL=postgresql://localhost/concors_team_test \
pnpm exec playwright test e2e/managed-team.spec.ts
```
