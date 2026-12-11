import { slackChannel } from "@grok/agent-sdk/channels/slack";

/**
 * Optional Slack surface. Mint with
 * `agent-sdk slack create --dir agents/tprm-monitor --name "Third-Party Risk Monitor"`.
 * Reads TPRM_MONITOR_SLACK_BOT_TOKEN / TPRM_MONITOR_SLACK_APP_TOKEN. The
 * update_vendor_status write renders an Approve / Deny card.
 *
 * To post the digest on a schedule, add bot/schedules/weekly-digest.ts
 * that calls the read tools and posts to a channel; schedules never
 * auto-fire under --dev.
 */
export default slackChannel({
  envPrefix: "TPRM_MONITOR",
  toolApprovals: true,
  suggestedPromptsTitle: "Third-party risk",
  suggestedPrompts: [
    { title: "Weekly digest", message: "Run the weekly TPRM digest." },
    { title: "Unregistered", message: "Reconcile the latest integration scan against the registry." },
    { title: "Overdue", message: "Which vendors are overdue for reassessment?" },
  ],
});
