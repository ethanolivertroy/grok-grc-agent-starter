import { defineTool } from "@grok/agent-sdk/tools";
import { z } from "zod";
import { loadRegistry } from "../lib/registry.js";

export default defineTool({
  description:
    "The vendor registry: every vendor with tier, inherent and residual risk, status, assessment date, and next reassessment. Filter by status or tier. This is the only source for vendor facts.",
  effect: "read",
  inputSchema: z.object({
    status: z.string().trim().max(60).optional().describe("Exact status, e.g. Approved, Retired"),
    tier: z.enum(["Tier 1", "Tier 2"]).optional(),
    includeRetired: z.boolean().default(false),
  }),
  async execute({ status, tier, includeRetired }) {
    const vendors = loadRegistry().filter(
      (row) =>
        (status === undefined || row.status === status) &&
        (tier === undefined || row.tier === tier) &&
        (includeRetired || row.status !== "Retired" || status === "Retired")
    );
    return { count: vendors.length, vendors };
  },
});
