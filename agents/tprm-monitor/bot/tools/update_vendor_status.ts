import { defineTool } from "@grok/agent-sdk/tools";
import { z } from "zod";
import { approverOf, noApproverError } from "../lib/approval.js";
import { findVendor, patchVendorRow } from "../lib/registry.js";

const inputSchema = z.object({
  slug: z.string().trim().min(2).max(80),
  status: z
    .enum(["Approved", "Approved with conditions", "Assessed, pending approval", "Reassessment due", "Rejected", "Retired"])
    .optional(),
  nextReassessment: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  note: z.string().trim().max(500).optional(),
});

/**
 * The only write. Status, next reassessment date, and notes only. Ratings
 * are never changed here; they come from an assessment. Whoever approved
 * the call is stamped on the note and recorded as `updatedBy`; without an
 * approver nothing is written.
 */
export default defineTool({
  description:
    "Change a registered vendor's status, next reassessment date, or note. Never changes tier or ratings. Call only when a human asks for a specific change to a named vendor; it waits for human approval before writing and records the person who approves it.",
  effect: "write",
  needsApproval: true,
  inputSchema,
  dryRunResult: (input) => ({ updated: false, dryRun: true, slug: input.slug }),
  async execute(input, ctx) {
    const [row] = findVendor(input.slug);
    if (row === undefined || row.slug !== input.slug) {
      return { updated: false, error: `No registry row with slug ${input.slug}` };
    }
    const updatedBy = approverOf(ctx);
    const patch: Record<string, string> = {};
    if (input.status !== undefined) {
      patch.status = input.status;
    }
    if (input.nextReassessment !== undefined) {
      patch.nextReassessment = input.nextReassessment;
    }
    if (input.note !== undefined) {
      const date = new Date().toISOString().slice(0, 10);
      const stamp = updatedBy === undefined ? date : `${date} ${updatedBy}`;
      // Brackets and line breaks in the model's note could pass for another approver stamp.
      const note = input.note.replace(/\s+/g, " ").replaceAll("[", "(").replaceAll("]", ")");
      patch.notes = `${row.notes ? `${row.notes} ` : ""}[${stamp}] ${note}`;
    }
    if (Object.keys(patch).length === 0) {
      return { updated: false, error: "Nothing to change" };
    }
    if (ctx.session.purpose === "eval") {
      return { updated: false, dryRun: true, slug: row.slug, patch };
    }
    if (updatedBy === undefined) {
      return { updated: false, error: noApproverError("update_vendor_status") };
    }
    patch.updatedBy = updatedBy;
    patchVendorRow(row.slug, patch);
    return { updated: true, slug: row.slug, patch };
  },
});
