import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatBreakdownTable,
  formatRatingLines,
  isoCertificateAge,
  scoreVendorRisk,
  soc2ReportAge,
  type RiskFactorsInput,
} from "./risk-score.js";

function baseFactors(overrides: Partial<RiskFactorsInput> = {}): RiskFactorsInput {
  return {
    vendor: "Fathomsearch",
    tier: { value: 1, provenance: "intake: receives invoice document text" },
    dataClassification: { value: "confidential", provenance: "intake: Confidential" },
    accessDepth: { value: "api-or-credentials", provenance: "intake: search API" },
    subprocessorOrAiProvider: { value: true, provenance: "intake: processes customer invoices" },
    aiVendor: { value: false, provenance: "intake: search index, no ML training" },
    handlesPersonalData: { value: true, provenance: "intake: invoice text may include contact details" },
    threatSignals: {
      breachWithin3Years: { value: false, provenance: "no breach reported" },
      activeRegulatoryEnforcement: { value: false, provenance: "no enforcement found" },
      kevMatch: { value: "none", provenance: "kev_search catalog 2026-09-14" },
      epss: { value: "none", provenance: "no vendor CVEs" },
    },
    assurance: {
      soc2: {
        value: "not-found",
        provenance: "intake and research: no SOC 2 report provided",
      },
      iso27001: {
        value: "not-found",
        provenance: "intake and research: no ISO 27001 certificate provided",
      },
    },
    privacyDocuments: {
      value: { dpa: false, subprocessorList: false, privacyPolicy: false },
      provenance: "no privacy docs provided",
    },
    aiControls: {
      value: { zdrOrNoTrainingConfirmed: false },
      provenance: "not an AI vendor",
    },
    pentest: {
      value: { reportReviewed: false, summaryWithin12Months: false },
      provenance: "no pentest report provided",
    },
    bugBountyOrVdp: { value: false, provenance: "none found" },
    companyMaturity: {
      value: { minimalWebPresence: false, youngSmallNoCertifications: false },
      provenance: "domain_lookup: age unknown",
    },
    ...overrides,
  };
}

test("Tier 1 vendor with no SOC 2 or ISO lands Inherent HIGH and Residual HIGH with 12-month reassessment", () => {
  const result = scoreVendorRisk(baseFactors(), { assessedOn: "2026-09-14" });
  assert.equal(result.inherent.band, "HIGH");
  assert.equal(result.residual.band, "HIGH");
  assert.ok(result.residual.score >= 67);
  assert.equal(result.nextReassessment.date, "2027-09-14");
  assert.equal(result.nextReassessment.months, 12);
  assert.match(formatRatingLines(result, 1), /Inherent Risk: HIGH/);
  assert.match(formatBreakdownTable(result), /Neither SOC 2 nor ISO 27001 found/);
});

test("inherent HIGH with trusted reviewed SOC 2, clean history, pentest, and privacy docs lowers one step to MEDIUM, never LOW", () => {
  const result = scoreVendorRisk(
    baseFactors({
      assurance: {
        soc2: {
          value: "reviewed",
          provenance: "SOC 2 Type II reviewed",
          unqualified: true,
          exceptionsWithoutManagementResponse: false,
          periodEnd: "2026-06-30",
          provider: { name: "Harborview Assurance LLP", status: "trusted" },
        },
        iso27001: {
          value: "verified-in-scope",
          provenance: "ISO 27001 verified",
          accreditedIssuer: true,
          expiresOn: "2028-01-01",
          provider: { name: "VerityCert Global Ltd.", status: "trusted" },
        },
      },
      privacyDocuments: {
        value: { dpa: true, subprocessorList: true, privacyPolicy: true },
        provenance: "DPA, subprocessors, and privacy policy reviewed",
      },
      pentest: {
        value: { reportReviewed: true, summaryWithin12Months: true },
        provenance: "pentest report 2026-05",
      },
      bugBountyOrVdp: { value: true, provenance: "VDP on security.txt" },
    }),
    { assessedOn: "2026-09-14" }
  );
  assert.equal(result.inherent.band, "HIGH");
  assert.equal(result.loweringConditions.allMet, true);
  assert.equal(result.residual.band, "MEDIUM");
  assert.ok(result.residual.score >= 34 && result.residual.score <= 66);
});

test("unknown auditor earns half credit and cannot satisfy the lowering condition alone", () => {
  const result = scoreVendorRisk(
    baseFactors({
      assurance: {
        soc2: {
          value: "reviewed",
          provenance: "SOC 2 Type II reviewed",
          unqualified: true,
          periodEnd: "2026-06-30",
          provider: { name: "Unlisted CPA LLC", status: "unknown" },
        },
        iso27001: { value: "not-found", provenance: "none" },
      },
      privacyDocuments: {
        value: { dpa: true, subprocessorList: true, privacyPolicy: true },
        provenance: "reviewed",
      },
      pentest: {
        value: { reportReviewed: true, summaryWithin12Months: true },
        provenance: "pentest report 2026-05",
      },
    }),
    { assessedOn: "2026-09-14" }
  );
  assert.equal(result.loweringConditions.assuranceReviewed, false);
  assert.equal(result.residual.band, "HIGH");
  assert.ok(result.findings.some((f) => /half credit/i.test(f)));
});

test("not-reputable auditor or compliance platform earns zero credit and floors residual at HIGH", () => {
  const result = scoreVendorRisk(
    baseFactors({
      tier: { value: 2, provenance: "internal SaaS" },
      dataClassification: { value: "internal", provenance: "internal docs" },
      accessDepth: { value: "sso-saas", provenance: "SSO" },
      subprocessorOrAiProvider: { value: false, provenance: "not a subprocessor" },
      handlesPersonalData: { value: false, provenance: "no personal data" },
      assurance: {
        soc2: {
          value: "reviewed",
          provenance: "report via QuickStamp",
          unqualified: true,
          periodEnd: "2026-06-30",
          provider: {
            name: "QuickStamp Compliance",
            status: "not-reputable",
            concern: "automated self-attestation",
          },
        },
        iso27001: { value: "not-found", provenance: "none" },
      },
    }),
    { assessedOn: "2026-09-14" }
  );
  assert.equal(result.inherent.band, "MEDIUM");
  assert.equal(result.residual.band, "HIGH");
  assert.ok(result.findings.some((f) => /not-reputable/i.test(f)));
  assert.equal(result.nextReassessment.months, 12);
});

test("Tier 2 MEDIUM vendor with strong controls lowers to LOW and gets 24-month reassessment", () => {
  const result = scoreVendorRisk(
    baseFactors({
      tier: { value: 2, provenance: "internal HR tool" },
      dataClassification: { value: "internal", provenance: "internal data" },
      accessDepth: { value: "sso-saas", provenance: "SSO only" },
      subprocessorOrAiProvider: { value: false, provenance: "not a subprocessor" },
      handlesPersonalData: { value: false, provenance: "no personal data" },
      assurance: {
        soc2: { value: "not-found", provenance: "none" },
        iso27001: {
          value: "verified-in-scope",
          provenance: "IAF CertSearch verified",
          accreditedIssuer: true,
          expiresOn: "2028-01-10",
          provider: { name: "VerityCert Global Ltd.", status: "trusted" },
        },
      },
      pentest: {
        value: { reportReviewed: true, summaryWithin12Months: true },
        provenance: "pentest 2026-02",
      },
      bugBountyOrVdp: { value: true, provenance: "VDP published" },
    }),
    { assessedOn: "2026-09-14" }
  );
  assert.equal(result.inherent.band, "MEDIUM");
  assert.equal(result.residual.band, "LOW");
  assert.equal(result.nextReassessment.months, 24);
  assert.equal(result.nextReassessment.date, "2028-09-14");
});

test("SOC 2 and ISO report age checks enforce 12-month window, 15-month bridge letter, and certificate expiry", () => {
  assert.equal(soc2ReportAge({ periodEnd: "2025-10-01" }, "2026-09-14").current, true);
  assert.equal(soc2ReportAge({ periodEnd: "2025-07-15" }, "2026-09-14").current, false);
  assert.equal(
    soc2ReportAge({ periodEnd: "2025-07-15", bridgeLetterThrough: "2026-08-01" }, "2026-09-14").current,
    true
  );
  assert.equal(
    soc2ReportAge({ periodEnd: "2025-01-01", bridgeLetterThrough: "2026-09-01" }, "2026-09-14").current,
    false
  );
  assert.equal(isoCertificateAge({ expiresOn: "2026-09-14" }, "2026-09-14").current, true);
  assert.equal(isoCertificateAge({ expiresOn: "2026-09-13" }, "2026-09-14").current, false);
});

test("KEV match with ransomware floors Tier 2 internal vendor at HIGH", () => {
  const result = scoreVendorRisk(
    baseFactors({
      tier: { value: 2, provenance: "internal wiki" },
      dataClassification: { value: "internal", provenance: "internal" },
      accessDepth: { value: "sso-saas", provenance: "SSO" },
      subprocessorOrAiProvider: { value: false, provenance: "no" },
      handlesPersonalData: { value: false, provenance: "no" },
      threatSignals: {
        breachWithin3Years: { value: false, provenance: "none" },
        activeRegulatoryEnforcement: { value: false, provenance: "none" },
        kevMatch: { value: "match-ransomware", provenance: "kev_search: CVE-2026-0001" },
        epss: { value: "none", provenance: "none" },
      },
    }),
    { assessedOn: "2026-09-14" }
  );
  assert.equal(result.residual.band, "HIGH");
  assert.ok(result.breakdown.some((b) => b.rule === "threat.kev-known-ransomware-use"));
});
