import type { ToolContext } from "@grok/agent-sdk/tools";

/**
 * The approver of an approval-gated call, from `ctx.approvedBy`. Agent SDK sets it
 * only when a model turn parked on `needsApproval` and someone approved the
 * call: the playground Approve button, a Slack card, or
 * `POST /v1/session/:id/approvals/:callId`. Direct calls (`agent-sdk tool call`,
 * `POST /v1/tools/:name`, MCP `call_tool`) skip approval and never set it.
 *
 * A Slack approval names the Slack user who clicked, because the session
 * principal is the thread, not a person. Anything else names the auth
 * principal, e.g. `local (local-dev-strict)` from the local playground.
 */
export function approverOf(ctx: Pick<ToolContext, "approvedBy">): string | undefined {
  const auth = ctx.approvedBy;
  if (auth === undefined) {
    return undefined;
  }
  const slackUser = auth.attributes?.user_id;
  const who = auth.authenticator === "slack" && slackUser ? slackUser : auth.principalId;
  return `${who} (${auth.authenticator})`;
}

export function noApproverError(toolName: string): string {
  return `${toolName} writes only after a person approves the call in the playground or on a Slack card. This call has no approver, so nothing was written. Direct calls (agent-sdk tool call, POST /v1/tools, MCP call_tool) skip approval and always get this error.`;
}
