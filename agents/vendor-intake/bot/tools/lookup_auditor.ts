import { defineTool } from "@grok/agent-sdk/tools";
import { z } from "zod";
import { EVIDENCE_TYPES, loadAuditorRegistry, lookupAuditor } from "../lib/auditor-registry.js";

/**
 * Trusted auditor registry lookup against `company/vendors/auditors.json`.
 * Exact match on a conservative normalized key (name or alias), with
 * per-evidence-type trust (`soc2`, `iso27001`, `other`) and location
 * disambiguation for shared names.
 */
export default defineTool({
  description:
    "Look up a SOC 2 CPA firm, ISO 27001 certification body, assessor, or compliance platform in the trusted auditor registry (company/vendors/auditors.json). Pass the firm name as printed on the report or certificate and the evidenceType ('soc2', 'iso27001', or 'other' for a compliance platform). Trust is granted per evidence type (AICPA peer review pass for soc2, IAF MLA accreditation for iso27001), so a trusted ISO body returns unknown for SOC 2 and nothing is trusted under other. Pass location (city/state from the report) to disambiguate firms with shared names. Pass the returned status into compute_risk_score as provider.status; never assign an auditor status yourself.",
  effect: "read",
  inputSchema: z.object({
    name: z
      .string()
      .trim()
      .min(1)
      .describe("Firm or platform name as printed on the report, certificate, or trust center"),
    evidenceType: z
      .enum(EVIDENCE_TYPES)
      .describe("soc2 for SOC 1/2/3 reports, iso27001 for ISO certificates, other for a compliance platform"),
    location: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe("City and state printed on the report, used to confirm entries that share a name"),
  }),
  async execute({ name, evidenceType, location }) {
    const registry = loadAuditorRegistry();
    const result = lookupAuditor(registry, name, { evidenceType, location });
    return {
      query: result.query,
      normalizedKey: result.normalizedKey,
      evidenceType: result.evidenceType,
      matched: result.matched,
      status: result.status,
      ...(result.statusByEvidence === undefined ? {} : { statusByEvidence: result.statusByEvidence }),
      reason: result.reason,
      registryUpdatedAt: registry.updatedAt,
      ...(result.entry === undefined
        ? {}
        : {
            entry: {
              id: result.entry.id,
              name: result.entry.name,
              aliases: result.entry.aliases,
              kind: result.entry.kind,
              status: result.entry.status,
              programs: result.entry.programs,
              accreditation: result.entry.accreditation,
              concerns: result.entry.concerns,
              ...(result.entry.location === undefined ? {} : { location: result.entry.location }),
              ...(result.entry.founded === undefined ? {} : { founded: result.entry.founded }),
              reviewedOn: result.entry.reviewedOn,
              nextReview: result.entry.nextReview,
              ...(result.entry.notes === undefined ? {} : { notes: result.entry.notes }),
            },
          }),
      ...(result.candidates === undefined ? {} : { candidates: result.candidates }),
      ...(result.verifyNextSteps === undefined
        ? {}
        : { verifyNextSteps: result.verifyNextSteps.map((step) => ({ ...step })) }),
    };
  },
});
