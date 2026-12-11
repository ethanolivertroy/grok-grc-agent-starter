import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineTool } from "@grok/agent-sdk/tools";
import { z } from "zod";
import { approverOf, noApproverError } from "../lib/approval.js";
import { assessmentsDir, slugify, today, upsertVendorRow } from "../lib/registry.js";
import { bandForScore } from "../lib/risk-score.js";

const rating = z.enum(["HIGH", "MEDIUM", "LOW"]);

const inputSchema = z.object({
  vendor: z.string().trim().min(2).max(200),
  website: z.string().trim().max(300).default(""),
  category: z.string().trim().max(120).default(""),
  dataAccess: z.string().trim().max(500),
  tier: z.enum(["Tier 1", "Tier 2"]),
  inherentRisk: rating,
  residualRisk: rating,
  inherentScore: z.number().int().min(0).max(100).optional(),
  residualScore: z.number().int().min(0).max(100).optional(),
  scoreVersion: z.string().trim().min(1).max(60).optional(),
  nextReassessment: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  businessOwner: z.string().trim().max(120).default(""),
  evidence: z.array(z.string().trim().max(200)).max(20).default([]),
  summary: z.string().trim().min(20).max(1500).describe("Three to five sentences of justification with provenance"),
  assessmentMarkdown: z.string().min(50).max(60_000).describe("The full assessment document"),
});

/**
 * The only write. Parks on approval, stubs in eval sessions, writes the
 * assessment file (gitignored) and a registry overlay row with status
 * "Assessed, pending approval" and `recordedBy` set to whoever approved the
 * call; without an approver nothing is written. A human moves it to
 * Approved or Rejected.
 */
export default defineTool({
  description:
    "Record a finished vendor assessment: writes company/vendors/assessments/<slug>.md and adds a registry row with status 'Assessed, pending approval'. Call only after presenting the assessment and being asked to record it. Waits for human approval before writing and records the person who approves it.",
  effect: "write",
  needsApproval: true,
  inputSchema,
  dryRunResult: (input) => ({ recorded: false, dryRun: true, slug: slugify(input.vendor) }),
  async execute(input, ctx) {
    const slug = slugify(input.vendor);
    if (slug === "") {
      // Every such name would share the slug "" and replace the previous one's row and file.
      return {
        recorded: false,
        error: "The vendor name has no Latin letters or digits to build a file name from. Record it under its Latin-script or legal name.",
      };
    }
    if (input.inherentRisk === "HIGH" && input.residualRisk === "LOW") {
      return {
        recorded: false,
        error: "Policy: inherent HIGH can end at MEDIUM residual, never LOW. Re-rate before recording.",
      };
    }
    if (input.inherentScore !== undefined && bandForScore(input.inherentScore) !== input.inherentRisk) {
      return {
        recorded: false,
        error: `inherentScore (${input.inherentScore}) does not match inherentRisk (${input.inherentRisk}). Use the values returned by compute_risk_score.`,
      };
    }
    if (input.residualScore !== undefined && bandForScore(input.residualScore) !== input.residualRisk) {
      return {
        recorded: false,
        error: `residualScore (${input.residualScore}) does not match residualRisk (${input.residualRisk}). Use the values returned by compute_risk_score.`,
      };
    }
    const row = {
      slug,
      name: input.vendor,
      website: input.website,
      category: input.category,
      dataAccess: input.dataAccess,
      tier: input.tier,
      inherentRisk: input.inherentRisk,
      residualRisk: input.residualRisk,
      ...(input.inherentScore === undefined ? {} : { inherentScore: input.inherentScore }),
      ...(input.residualScore === undefined ? {} : { residualScore: input.residualScore }),
      ...(input.scoreVersion === undefined ? {} : { scoreVersion: input.scoreVersion }),
      status: "Assessed, pending approval",
      assessedOn: today(),
      nextReassessment: input.nextReassessment,
      evidence: input.evidence,
      businessOwner: input.businessOwner,
      notes: input.summary,
    };
    if (ctx.session.purpose === "eval") {
      return { recorded: false, dryRun: true, row };
    }
    const recordedBy = approverOf(ctx);
    if (recordedBy === undefined) {
      return { recorded: false, error: noApproverError("record_assessment") };
    }
    const recordedRow = { ...row, recordedBy };
    const dir = assessmentsDir();
    const name = `${slug}.md`;
    // On a case-insensitive file system (the macOS and Windows default), readme.md is the tracked README.md.
    const clash = readdirSync(dir).find((entry) => entry !== name && entry.toLowerCase() === name);
    if (clash !== undefined) {
      return {
        recorded: false,
        error: `${name} would overwrite ${clash} on a case-insensitive file system, so nothing was written. Record the vendor under its full legal name.`,
      };
    }
    const file = join(dir, name);
    writeFileSync(file, `${input.assessmentMarkdown.trimEnd()}\n`, "utf8");
    upsertVendorRow(recordedRow);
    return { recorded: true, file, row: recordedRow };
  },
});
