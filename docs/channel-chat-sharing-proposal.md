# Proposal for sharing a coding chat in a channel

This is a design proposal. The workspace update includes no sharing code.

## An example

Simone is halfway through a Claude Code session on his laptop and wants Tong to review the approach. He chooses **Share in channel**, selects **Hologram → #release**, and sees exactly which messages and code blocks would be posted. He removes a turn with a customer name, adds a short question and confirms. Tong opens a read-only transcript in the channel. The laptop can go offline. New messages in Simone’s original chat remain private.

## Start with snapshots

- Offer sharing only from the owner’s chat. Require the sender to be able to post to the destination. Show the team, channel, audience and message count at confirmation, including whether new members can read the channel history.
- Export only selected user messages and assistant replies through a versioned allowlist. Exclude hidden reasoning, internal prompts, tool calls and results, environment variables, files, local paths in metadata, terminal streams, approvals, provider session IDs and preview credentials. Treat text and code as sensitive too. Flag possible secrets, block unresolved high-confidence matches and show the final redacted content locally before upload.
- Store a bounded, immutable text snapshot in the control plane. Render code as inert text with no automatically loaded external images or embedded tools. Post a channel card with title, sender, date, message count and **Read chat**. Keep discussion in a thread.
- Require current access to that specific channel on every read, including deep links. No public download links. Use the channel’s retention policy. Allow the sender or moderator to revoke a share. Remove cached views on revocation, leaving or losing access. Explain that copies already made by readers cannot be recalled.
- Never give the reader a live connection to the owner’s machine, subscription or original agent. Reading costs no model credits. A channel bot should not ingest the transcript automatically.

## A later fork

After testing read-only sharing, consider **Continue as new chat**. The reader chooses their own machine, project, provider and billing mode, reviews a bounded excerpt, and writes the first instruction. Copy the excerpt as untrusted reference material into a fresh session. Do not copy the original runtime state, pending actions, filesystem, credentials, permissions or provider history. Show the reader any missing repository or revision context. Starting the new agent requires confirmation. It runs under the reader’s own permissions and budget. A fork is independent and never syncs back.

## Decisions for the pilot

1. Start with selected turns or preselect the full visible conversation?
2. Should an owner opt in to forking per share, given that a fork survives revocation?
3. Should shared transcripts expire sooner than normal channel history?

I recommend selected turns, read-only sharing first, and the channel’s existing retention period. Test membership changes, private channels, revocation, secrets inside code blocks, prompt injection in transcripts, an offline sender and a reader with a different provider before enabling forks.
