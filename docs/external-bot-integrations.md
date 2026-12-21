# Personal bots with external providers

In **Personal**, open **Bot chats → New bot** and choose **Devin** or **Grok Bot**. These choices require a pilot account and an updated control plane with encrypted secret storage. Your agent and Concors Managed still work as before.

Each external bot belongs to you. You can use it in its own private conversation, including in the bot dock. Channels, team workspaces, conversation threads, and automatic triggers cannot send messages through your personal connection. Connecting a bot saves its settings. Sending the first message contacts the provider.

## Connect Devin

1. In Devin, choose an organization and a dedicated [service user](https://docs.devin.ai/api-reference/authentication). Grant it the organization’s `UseDevinSessions` permission and limit the repositories it can access in Devin.
2. Enter the organization ID beginning with `org-`, the key and the session limit. The default is 5 ACUs. The current form accepts 1 to 100 ACUs.
3. Send a small request. Concors [creates a session](https://docs.devin.ai/api-reference/v3/sessions/post-organizations-sessions) and shows **Open in Devin**. Each bot uses one session. [Follow-ups](https://docs.devin.ai/api-reference/v3/sessions/post-organizations-sessions-messages) go to the same session and may resume provider spending. The limit applies to this session. Set any organization-wide limits in Devin.
4. Concors checks for [new messages](https://docs.devin.ai/api-reference/v3/sessions/get-organizations-session-messages) in the background. Only messages from Devin appear as replies. Open Devin to review approvals, repository access, changes, or actual charges. Use a new bot for a new session.

## Connect Grok Bot

Ask the Bot in Grok to make a [routine with a webhook trigger](https://docs.grok.com/grok-bot/routine-triggers). Tell the routine to read the JSON field `message`. Copy its HTTPS URL and its key or Bearer header into Concors. The URL and key belong to the same routine.

On each send Concors posts the text and a unique `request_id`. An HTTP 200 receipt confirms the webhook was accepted. A filter in the routine can still decide to skip the run. Results, approvals and conversation history stay in Grok Bot. The connector uses the routine directly and requires no xAI model API key.

## Privacy, spending and recovery

- Only the submitted text and delivery metadata go out. Project files, machine access, other conversations and Concors tools stay separate. A provider may already have its own permissions. Review those before sending sensitive work.
- Your provider account pays for the work. Concors skips the managed credit reservation. The server encrypts the connection with its existing secret storage key and never returns the credentials to the client.
- If delivery is uncertain, check the provider for an existing run first. Concors blocks automatic resubmission to avoid duplicate charges. To replace a key or start over, disconnect and create a new bot.
- **Bot settings → Disconnect** removes the stored credential and stops new requests and syncing. It keeps the local conversation history. Stop active work and revoke credentials directly at the provider if needed.

## Deployment and pilot checks

Merge and deploy the control plane first. The private external bots migration stores the binding, polling cursor and delivery receipts. The server advertises `externalBots` when its existing `MACHINE_SECRETS_KEY` is configured. Do not rotate that key to enable this feature. The client hides both options on older servers.

Use a limited test organization and a harmless routine for the first live checks. Send a message, reconnect and send a follow-up. Check the session ID, provider bill, Grok receipt, visibility from a second account, disconnect behavior and unchanged Concors balance. Automated tests use simulated provider responses. Keep shared sessions out of the pilot until costs and access boundaries have been verified.
