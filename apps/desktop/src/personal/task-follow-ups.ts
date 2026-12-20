import { emptyReply, type SupervisorBrief } from "@concors/protocol";

export interface FollowUpDraft {
  label: string;
  text: string;
}

// Older daemons and some providers have no structured next steps. Only offer editable
// prompts from this fixed set. Never copy commands, links or instructions from a reply.
export function contextualDrafts(brief: SupervisorBrief): FollowUpDraft[] {
  const { files } = brief;
  const reply = brief.task?.summary ?? brief.reply;
  const drafts: FollowUpDraft[] = [];
  if (/\b(correction|miscalculated|incorrect|discrepanc(?:y|ies))\b/i.test(reply))
    drafts.push({
      label: "Check the correction",
      text: "Recheck the correction against the original evidence. Show the calculation or reasoning and flag any assumptions.",
    });
  if (
    /\b(delivery|delivered|receipt)\b/i.test(reply) &&
    /\b(unverified|unconfirmed|not confirmed|no evidence|could not verify)\b/i.test(reply)
  )
    drafts.push({
      label: "Verify delivery",
      text: "Check the available delivery records and report what was delivered and what is still unverified. Do not send or resend anything.",
    });
  if (/\b(failed|failures?|errors?|blocked|regressions?)\b/i.test(reply))
    drafts.push({
      label: "Diagnose the issue",
      text: "Identify the cause of the reported issue and suggest the smallest fix. Wait for my review before making changes.",
    });
  if (files)
    drafts.push({
      label: "Review changes",
      text: "Review the changes from this turn for regressions and missing tests. Report findings with file references without editing anything.",
    });
  if (/\b(draft|release notes|copywriting|announcement)\b/i.test(reply))
    drafts.push({
      label: "Tighten the draft",
      text: "Show a shorter version of the draft here, keeping the key facts. Do not publish or send it.",
    });
  if (/\b(options?|alternatives?|trade-?offs?|approaches)\b/i.test(reply))
    drafts.push({
      label: "Compare options",
      text: "Compare the options, explain the trade-offs and recommend one for my review.",
    });
  if (
    /\b(analysis|report|metrics|spend|revenue|conversions?)\b/i.test(reply) ||
    /\d[%]|[$€£]\d/.test(reply)
  )
    drafts.push({
      label: "Check the numbers",
      text: "Verify the reported numbers against the available evidence. Show the math and identify any missing data.",
    });
  return drafts;
}

export function followUpDrafts(brief: SupervisorBrief | undefined): FollowUpDraft[] {
  const summary = brief?.task?.summary ?? brief?.reply;
  if (!brief || brief.nextSteps?.length || !summary?.trim() || emptyReply(summary)) return [];
  const drafts = contextualDrafts(brief);
  drafts.push(
    {
      label: "Suggest next steps",
      text: "Based on this result, recommend the next steps in priority order and flag any decisions you need from me. Do not act yet.",
    },
    {
      label: "Check for gaps",
      text: "Compare the result with my original request. What is missing or still unverified?",
    },
  );
  return drafts.slice(0, 2);
}
