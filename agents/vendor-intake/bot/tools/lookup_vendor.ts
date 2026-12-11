import { defineTool } from "@grok/agent-sdk/tools";
import { z } from "zod";
import { findVendor, recentlyAssessed } from "../lib/registry.js";

export default defineTool({
  description:
    "Check the vendor registry for an existing row before assessing. Returns matching vendors with their tier, ratings, status, assessment date, and whether the vendor was assessed within the dedup window (30 days, measured from profile.asOf when that field is set). Call it first for every intake.",
  effect: "read",
  inputSchema: z.object({
    name: z.string().trim().min(2).max(200).describe("Vendor name from the intake"),
  }),
  async execute({ name }) {
    const matches = findVendor(name);
    return {
      name,
      count: matches.length,
      matches: matches.map((row) => ({
        ...row,
        recentlyAssessed: recentlyAssessed(row),
      })),
      dedupWindowDays: 30,
    };
  },
});
