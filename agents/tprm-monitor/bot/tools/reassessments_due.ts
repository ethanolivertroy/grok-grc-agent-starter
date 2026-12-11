import { defineTool } from "@grok/agent-sdk/tools";
import { z } from "zod";
import { reassessmentsDue } from "../lib/reconcile.js";
import { loadRegistry } from "../lib/registry.js";

export default defineTool({
  description:
    "Vendors whose next reassessment is overdue or due within a window (default 30 days). The comparison date is profile.asOf when that field is set, otherwise today. Retired vendors are excluded.",
  effect: "read",
  inputSchema: z.object({
    withinDays: z.number().int().min(0).max(365).default(30),
  }),
  async execute({ withinDays }) {
    const report = reassessmentsDue(loadRegistry(), withinDays);
    return {
      ...report,
      overdueCount: report.overdue.length,
      dueSoonCount: report.dueSoon.length,
    };
  },
});
