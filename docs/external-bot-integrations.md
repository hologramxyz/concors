# Personal bots with external providers

In **Personal**, open **Bot chats → New bot → Bot settings → Runs on** and choose **Devin** or **Grok Bot**. These choices require a pilot account and a control plane with encrypted secret storage. Only you can use your connection, in its own private chat or the bot dock.

Your provider bills you for the work. The connection spends no Concors credits. Connecting the bot saves its settings. Sending the first message contacts the provider.

## Start a Devin session

1. Pick **Devin → New session**. Use a dedicated [service user](https://docs.devin.ai/api-reference/authentication) in a restricted organization. Limit repository access. Starting a session requires `UseDevinSessions`. [Follow-ups](https://docs.devin.ai/api-reference/v3/sessions/post-organizations-sessions-messages) require `ManageOrgSessions`, which also allows broader management of organization sessions. Use an automation below if that permission is too broad. To list the organization's sessions in **Tasks**, also grant `ViewOrgSessions`; without it Tasks shows no Devin sessions. Top-level sessions active in the last week appear there, read-only, and open in Devin.
2. Copy the organization ID from **Settings → Devin API** in Devin. Keep the `org_` or `org-` prefix exactly as shown. Enter the key and a session limit of 1 to 100 ACUs. The default is 5 ACUs.
3. Send a small request. Concors [creates a session](https://docs.devin.ai/api-reference/v3/sessions/post-organizations-sessions) and shows **Open in Devin**. Each bot uses one session. Follow-ups go to the same session and can resume spending. Create a new bot for a new session.
4. Concors checks for [new messages](https://docs.devin.ai/api-reference/v3/sessions/get-organizations-session-messages) in the background and posts Devin’s answers here. Open Devin for approvals, repository access, changes and charges.

## Connect an existing bot

Each message is an independent webhook request. Configure spending limits, approvals and permissions in the provider before you send one. The Devin session cap above applies only to **New session**.

- **Grok Bot** — Ask Grok Bot to create a [routine with a webhook trigger](https://docs.grok.com/grok-bot/routine-triggers). Enter its HTTPS URL and webhook key in Concors. You can also paste the full Bearer value. No xAI model key is needed.
- **Devin → Existing automation** — Create a [webhook automation](https://docs.devin.ai/product-guides/automations) for the intended bot. Enter its HTTPS URL and webhook secret in Concors. Keep the secret out of the URL.

Each webhook includes the submitted `message` and a unique `request_id`. A receipt only confirms delivery. The provider may filter the event or require approval. To receive answers in Concors, complete the steps below **before sending your first message**.

### Set up replies via MCP

1. Open the connected bot’s **Bot settings → Replies via MCP → Create reply key**. Keep settings open until you have copied the connection details. The server stores only a hash of this key.
2. Add a private remote Streamable HTTP MCP server to the bot. In [Grok Bot](https://docs.grok.com/grok-bot/mcp), use **Connect apps → Add a custom connector**. In Devin, make the custom MCP available to the bot running the automation. Set the URL to **MCP URL**. Add an `Authorization` header and paste the complete value beginning with `Bearer `. Keep this header out of prompts, messages and shared tools.
3. Copy **Routine instructions** or **Automation instructions** into the provider’s instructions. The bot should use the top-level `message` as its task and call `concors_reply` with the original `request_id` and its final answer in `text` (up to 8,000 characters). Only one answer is stored per request, even if the tool retries.
4. Send “Reply with hello” in the private DM. Approve the tool at the provider if prompted. Look for the answer and **Replies connected**. If you only see a pending reply, check filters, run history, tool access and approvals at the provider. Each request expires after 24 hours.
5. **Replace reply key** invalidates the existing connector and outstanding requests immediately. Update the Authorization header at the provider before sending again.

## Let Devin work your chats

A Devin bot you connect can work your chats in every project, with nothing to pick. In Bot
settings, **Chat access** shows On with one **Turn off** switch. Its `concors_control` tool can list
your projects, list and read their chats, queue a message in one, and start a new chat. A chat Devin
starts is a normal chat in that project with the bot as its owner.

- A bot with a reply connector uses that connector, so there is nothing to add. A bot connected
  with an API key has no connector, so Chat access is On and waiting for a key: **Create key**, then add the MCP URL and
  Authorization header to that Devin bot as a remote MCP server. **New key** replaces a lost one.
- Bots connected before chat access existed start Off. Their owner turns it on.
- Requests run through your own Concors app, so nothing runs on a machine while the app is closed
  there. Devin never holds a machine credential.
- The server checks every request against the switch. Supervisor and personal bot chats are never
  listed or reachable.
- Devin cannot answer approvals, change settings, edit the layout, interrupt or delete chats.
- An agent Devin starts or messages works with that project's normal access: it can read and change
  the project's files and run commands the chat is allowed to run. Turn chat access off if you would
  not let Devin instruct an agent in any of your projects. What a chat replies goes back to Devin.
- Turn off or Disconnect stops access at once and drops requests on their way. So does replacing
  the key.

## Privacy and recovery

- Only submitted text and delivery metadata go out. The reply connector cannot choose a different destination or hold a machine credential. For a Devin bot with chat access on, the same key can also read, message and start chats in your projects through your open app. Review the provider’s own access before sharing sensitive work.
- The server encrypts provider credentials. **Bot settings → Disconnect** removes the credentials, revokes the reply key and stops syncing. The conversation remains available. Stop any active work and revoke credentials at the provider separately.
- If delivery is uncertain, check for a run at the provider first. Concors blocks automatic resubmission to avoid duplicate charges. To change provider credentials, disconnect and create a new bot.

## Deployment and pilot checks

Deploy the control plane and migration `0057_external_bot_replies` first. The server advertises `externalBots` and `externalReplies` when its existing `MACHINE_SECRETS_KEY` is configured. Keep that key unchanged. The public HTTPS address in `PUBLIC_API_URL` must accept POST requests to `/api/v1/team/bot-replies/mcp` and forward the Authorization header. Existing Grok routines remain receipt-only until their owners enable replies.

Use a restricted test organization and a harmless routine for live checks. Verify one Devin session and a follow-up, then one run and one returned answer for each webhook provider. Reopen the DM, try another account, rotate the reply key and disconnect. Check the provider bill and unchanged Concors balance. Automated checks use simulated provider responses.
