import { defineTool } from "@grok/agent-sdk/tools";
import { z } from "zod";
import { fixtureToday } from "../lib/company.js";
import {
  formatBandWithScore,
  formatBreakdownTable,
  formatRatingLines,
  formatTopDrivers,
  parseIsoDay,
  riskFactorsSchema,
  scoreVendorRisk,
} from "../lib/risk-score.js";

export const computeRiskScoreInputSchema = riskFactorsSchema.extend({
  assessmentDate: z
    .string()
    .trim()
    .refine((value) => parseIsoDay(value) !== undefined, "assessmentDate must be a valid YYYY-MM-DD date")
    .optional()
    .describe("Assessment Date (YYYY-MM-DD). Defaults to the fixture date (profile.asOf) or today in UTC."),
});

/**
 * Deterministic 0-100 vendor risk scoring tool per the Meridian Vendor
 * Security Policy (`company/policies/vendor-security-policy.md`). The model
 * collects provenance-backed factors and calls this tool; it never computes
 * a risk score or reassessment date by hand.
 */
export default defineTool({
  description:
    "Compute the deterministic 0-100 vendor risk score (higher is riskier) from provenance-backed factors per the Meridian Vendor Security Policy. Returns inherent and residual scores with bands (LOW 0-33, MEDIUM 34-66, HIGH 67-100), factor breakdown, policy floors applied, lowering conditions, findings, the Next Reassessment date, and preformatted markdown blocks. Every factor needs a provenance string citing the tool, document, or intake field. For reviewed SOC 2 or ISO 27001 evidence, look up the issuer with lookup_auditor first and pass its status in provider.status. Never hand-compute a score or reassessment date; call this tool.",
  effect: "read",
  inputSchema: computeRiskScoreInputSchema,
  async execute({ assessmentDate, ...factors }) {
    const assessedOn = assessmentDate ?? fixtureToday();
    const result = scoreVendorRisk(factors, { assessedOn });
    return {
      ...result,
      formatted: {
        ratingLines: formatRatingLines(result, factors.tier.value),
        inherent: formatBandWithScore(result.inherent),
        residual: formatBandWithScore(result.residual),
        nextReassessmentHeader: `**Next Reassessment:** ${result.nextReassessment.date}`,
        topDrivers: formatTopDrivers(result),
        breakdownTable: formatBreakdownTable(result),
      },
    };
  },
});
