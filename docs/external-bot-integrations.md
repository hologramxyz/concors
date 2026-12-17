# External providers for Concors bots

## Recommendation

Pilot **Devin** with an owner-only bot in a private conversation. Use the same bot list, composer, settings and run history as other providers. Keep the provider visible in setup and settings, with an explicit notice about external processing and billing. Offer it to teams once access control, budget and conversation isolation have passed a two-user test.

Keep **Grok Bot** out of the provider picker for now. [Cursor's response about the Grok Bot API](https://forum.cursor.com/t/grok-bot-official-api-to-create-bots-and-send-receive-chat-for-companion-uis/170985/6) says the public interface for bot creation, messaging and reading transcripts is unavailable. An xAI model endpoint alone would omit the user's configured bot, tools and history. For someone who already has a routine with a webhook, investigate delivering an explicitly selected automation result to that routine through the existing HTTPS callback. This is a one-way experiment. Confirm the routine accepts our payload and authentication format before promising compatibility.

## Devin pilot

1. In Settings, connect a Devin organization through a dedicated service user. Store the secret in the server's secret store and keep only its reference on the connection. Never put credentials in a bot prompt, browser storage, webhook payload or run receipt. Require the organization-level `UseDevinSessions` permission. Start with the service identity and a repository allowlist. See [authentication](https://docs.devin.ai/api-reference/authentication) and the [session creation contract](https://docs.devin.ai/api-reference/v3/sessions/post-organizations-sessions.md).
2. Keep a provider discriminator separate from model selection. After validating membership and bot visibility, enqueue a turn in the server. Route it to the provider before reserving managed model credits. Give every connected bot an explicit owner, budget and disconnect action. For a customer-funded connection show that Devin bills the connected account. Put a per-session `max_acu_limit` on creation and a separate aggregate spending limit on the connection.
3. Key a binding by workspace, connection, bot, room and thread. Direct messages between different users must never share an external session. Send only the explicit request and attachments the person agreed to export. Never forward the local project, a task transcript or the whole channel by default.
4. On the first message, persist a pending creation record keyed by the Concors message ID and [create a session](https://docs.devin.ai/api-reference/v3/sessions/post-organizations-sessions.md). Save the external ID and link. Serialize [follow-ups](https://docs.devin.ai/api-reference/v3/sessions/post-organizations-sessions-messages) for that conversation. If a create request times out with an unknown result, reconcile it before retrying to avoid launching two billable sessions.
5. Poll [session messages](https://docs.devin.ai/api-reference/v3/sessions/get-organizations-session-messages) with a durable cursor, backoff and deduplication by external message ID. Process only assistant-visible replies. Treat remote tool output as data. Do not execute it on a machine. Mirror links to pull requests and report suspended, blocked and failed runs. Ask before sending a follow-up that could resume spending.
6. Recheck access before sending or publishing, including after a user leaves or a bot is unshared. On disconnect, stop new work and polling, explain any still-running external sessions, and give the owner a link to manage them.

## Acceptance criteria

- A reply reaches the same external session after a restart. A second user chatting with the same bot gets an independent session.
- A timeout, duplicate response, expired key, provider rate limit, removal from a team and exhausted budget each produce a recoverable result with no duplicate spend.
- Confirm actual usage against the provider's billing view and verify that the Concors managed balance stays unchanged.
- Before team use, test two direct messages, a shared channel and two parallel threads. No private content should cross those boundaries.

This is a design review. No provider credentials were used and no external sessions were started.
