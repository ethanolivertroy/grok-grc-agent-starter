import { slackChannel } from "@grok/agent-sdk/channels/slack";

/**
 * Optional Slack surface. Mint with
 * `agent-sdk slack create --dir agents/vendor-intake --name "Vendor Intake Agent"`.
 * Reads VENDOR_INTAKE_SLACK_BOT_TOKEN / VENDOR_INTAKE_SLACK_APP_TOKEN. The
 * record_assessment write renders an Approve / Deny card in the thread.
 *
 * To wake on intake posts in a channel instead of mentions, add
 * `engagement: { channelPosts: { allow: ["<channel ID>", "#vendor-intake"], posts: "top-level" } }`
 * and create the app with `--channel-posts`. `allow` needs at least one
 * channel ID (it starts with C or G); a `#name` alone fails validation.
 */
export default slackChannel({
  envPrefix: "VENDOR_INTAKE",
  toolApprovals: true,
  suggestedPromptsTitle: "Vendor intake",
  suggestedPrompts: [
    {
      title: "New vendor request",
      message:
        "New Vendor Intake Request\nVendor Name: Fathomsearch\nWebsite: https://fathomsearch.example\nVendor Contact Email: sales@fathomsearch.example\nSubmitted By: platform-eng@meridian.example\nData Sensitivity: Confidential\nAdditional Notes: Search API for invoice text; sends document contents to the vendor\nType of request: SaaS annual subscription",
    },
    {
      title: "Existing vendor",
      message:
        "New Vendor Intake Request\nVendor Name: Quillnote\nWebsite: https://quillnote.example\nData Sensitivity: Internal\nSubmitted By: it@meridian.example",
    },
  ],
});
