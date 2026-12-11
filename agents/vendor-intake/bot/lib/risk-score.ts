/**
 * Deterministic vendor risk scoring engine (0-100, higher is riskier) encoding
 * the Meridian Vendor Security Policy (`company/policies/vendor-security-policy.md`)
 * as weighted factors, policy floors, and lowering rules.
 *
 * The model collects provenance-backed facts and calls `compute_risk_score`;
 * code computes the inherent score, residual score, risk band, floors, and next
 * reassessment date so the same evidence always yields the same rating.
 */

import { z } from "zod";
import { AUDITOR_STATUSES, type AuditorStatus } from "./auditor-registry.js";
import { addMonths } from "./registry.js";

/** Bump when a weight, threshold, floor, or policy rule changes. */
export const RISK_SCORE_VERSION = "meridian-vsp-1.0";

export const RISK_BANDS = ["LOW", "MEDIUM", "HIGH"] as const;
export type RiskBand = (typeof RISK_BANDS)[number];

/** Lower bound of each band on the 0-100 scale: LOW 0-33, MEDIUM 34-66, HIGH 67-100. */
export const BAND_FLOORS: Readonly<Record<RiskBand, number>> = {
  LOW: 0,
  MEDIUM: 34,
  HIGH: 67,
};

export function bandForScore(score: number): RiskBand {
  if (score >= BAND_FLOORS.HIGH) {
    return "HIGH";
  }
  if (score >= BAND_FLOORS.MEDIUM) {
    return "MEDIUM";
  }
  return "LOW";
}

export function bandBelow(band: RiskBand): RiskBand {
  switch (band) {
    case "HIGH":
      return "MEDIUM";
    case "MEDIUM":
      return "LOW";
    case "LOW":
      return "LOW";
  }
}

export function bandAbove(band: RiskBand): RiskBand {
  switch (band) {
    case "LOW":
      return "MEDIUM";
    case "MEDIUM":
      return "HIGH";
    case "HIGH":
      return "HIGH";
  }
}

/**
 * Every scoring weight in one place. Positive numbers add risk; negative numbers
 * are credits. Tune these alongside `company/policies/vendor-security-policy.md`
 * and bump `RISK_SCORE_VERSION` whenever they change.
 */
export const RISK_SCORE_WEIGHTS = {
  inherent: {
    dataClassification: { public: 10, internal: 40, confidential: 70 },
    accessDepth: {
      none: 0,
      "sso-saas": 5,
      "api-or-credentials": 10,
      "production-or-infrastructure": 15,
    },
    subprocessorOrAiProvider: 10,
    highFloor: BAND_FLOORS.HIGH,
  },
  threatSignals: {
    breachWithin3Years: 20,
    activeRegulatoryEnforcement: 15,
    kevMatch: 20,
    kevKnownRansomwareUse: 5,
    epssHigh: 15,
    epssNotable: 8,
  },
  controlGaps: {
    noSoc2OrIso: 15,
    assuranceFoundNotReviewed: 8,
    soc2ExceptionsWithoutManagementResponse: 8,
    assuranceFromNotReputableProvider: 10,
    privacyDocumentsMissing: 8,
    aiVendorWithoutZdr: 15,
    noPentestAndNoBugBounty: 5,
    companyMaturity: 15,
  },
  controlCredits: {
    assuranceReviewed: -10,
    assuranceReviewedUnknownAuditor: -5,
    pentestReportReviewed: -15,
    bugBountyOrVdp: -3,
    zdrOrNoTrainingConfirmed: -5,
    privacyDocumentsComplete: -3,
    cleanHistory: -5,
  },
  reportAge: {
    soc2CreditMonths: 12,
    soc2BridgeMonths: 15,
    bridgeLetterMaxGapMonths: 3,
  },
  reassessmentMonths: {
    tier1OrHigh: 12,
    standard: 24,
  },
} as const;

// ---------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------

export function parseIsoDay(value: string | undefined): Date | undefined {
  const match = value?.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match === null || match === undefined) {
    return undefined;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date
    : undefined;
}

function shiftDateMonths(date: Date, months: number): Date {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return target;
}

export type ReportAgeCheck = { current: boolean; detail: string };

/** SOC 2 Type II earns credit when periodEnd is within 12 months, or 15 months with a bridge letter reaching within 3 months. */
export function soc2ReportAge(
  soc2: { periodEnd?: string; bridgeLetterThrough?: string },
  assessedOn: string | undefined
): ReportAgeCheck {
  const age = RISK_SCORE_WEIGHTS.reportAge;
  const assessed = parseIsoDay(assessedOn);
  if (assessed === undefined) {
    return { current: false, detail: "no assessment date, so report age cannot be checked" };
  }
  const periodEnd = parseIsoDay(soc2.periodEnd);
  if (periodEnd === undefined) {
    return { current: false, detail: "no audit period end date recorded" };
  }
  if (periodEnd > assessed) {
    return { current: false, detail: `period end ${soc2.periodEnd} is after the assessment date ${assessedOn}` };
  }
  if (shiftDateMonths(periodEnd, age.soc2CreditMonths) >= assessed) {
    return {
      current: true,
      detail: `period end ${soc2.periodEnd}, within ${age.soc2CreditMonths} months of ${assessedOn}`,
    };
  }
  if (shiftDateMonths(periodEnd, age.soc2BridgeMonths) >= assessed) {
    const bridge = parseIsoDay(soc2.bridgeLetterThrough);
    if (bridge !== undefined && bridge >= periodEnd && shiftDateMonths(bridge, age.bridgeLetterMaxGapMonths) >= assessed) {
      return {
        current: true,
        detail: `period end ${soc2.periodEnd} with bridge letter through ${soc2.bridgeLetterThrough}`,
      };
    }
    return {
      current: false,
      detail: `period end ${soc2.periodEnd} is 12-15 months old and no bridge letter reaches within ${age.bridgeLetterMaxGapMonths} months of ${assessedOn}`,
    };
  }
  return {
    current: false,
    detail: `period end ${soc2.periodEnd} is more than ${age.soc2BridgeMonths} months before ${assessedOn}`,
  };
}

/** ISO 27001 certificate earns credit only while valid on the assessment date. */
export function isoCertificateAge(iso: { expiresOn?: string }, assessedOn: string | undefined): ReportAgeCheck {
  const assessed = parseIsoDay(assessedOn);
  if (assessed === undefined) {
    return { current: false, detail: "no assessment date, so certificate validity cannot be checked" };
  }
  const expires = parseIsoDay(iso.expiresOn);
  if (expires === undefined) {
    return { current: false, detail: "certificate expiry date missing" };
  }
  return expires >= assessed
    ? { current: true, detail: `valid through ${iso.expiresOn}` }
    : { current: false, detail: `expired ${iso.expiresOn}, before ${assessedOn}` };
}

// ---------------------------------------------------------------------------
// Input schema
// ---------------------------------------------------------------------------

const provenanceSchema = z
  .string()
  .trim()
  .min(1, "provenance is required: cite the tool, document, or intake field supporting this value");

const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD")
  .refine((value) => parseIsoDay(value) !== undefined, "not a valid calendar date");

function withProvenance<T extends z.ZodTypeAny>(value: T) {
  return z.object({ value, provenance: provenanceSchema });
}

export const assuranceProviderSchema = z.object({
  name: z.string().trim().min(1),
  status: z.enum(AUDITOR_STATUSES),
  platform: z.string().trim().min(1).optional(),
  concern: z.string().trim().min(1).optional(),
});
export type AssuranceProvider = z.infer<typeof assuranceProviderSchema>;

export const riskFactorsSchema = z.object({
  vendor: z.string().trim().min(1).optional(),
  tier: withProvenance(z.union([z.literal(1), z.literal(2)])),
  dataClassification: withProvenance(z.enum(["public", "internal", "confidential"])),
  accessDepth: withProvenance(
    z.enum(["none", "sso-saas", "api-or-credentials", "production-or-infrastructure"])
  ),
  subprocessorOrAiProvider: withProvenance(z.boolean()),
  aiVendor: withProvenance(z.boolean()),
  handlesPersonalData: withProvenance(z.boolean()),
  threatSignals: z.object({
    breachWithin3Years: withProvenance(z.boolean()),
    activeRegulatoryEnforcement: withProvenance(z.boolean()),
    kevMatch: withProvenance(z.enum(["none", "match", "match-ransomware"])),
    epss: withProvenance(z.enum(["none", "notable", "high"])),
  }),
  assurance: z.object({
    soc2: z.object({
      value: z.enum(["not-found", "found-not-reviewed", "summary-reviewed", "reviewed"]),
      provenance: provenanceSchema,
      unqualified: z.boolean().optional(),
      exceptionsWithoutManagementResponse: z.boolean().optional(),
      periodEnd: isoDateSchema.optional(),
      bridgeLetterThrough: isoDateSchema.optional(),
      provider: assuranceProviderSchema.optional(),
    }),
    iso27001: z.object({
      value: z.enum(["not-found", "found-not-verified", "verified-in-scope"]),
      provenance: provenanceSchema,
      accreditedIssuer: z.boolean().optional(),
      expiresOn: isoDateSchema.optional(),
      provider: assuranceProviderSchema.optional(),
    }),
  }),
  privacyDocuments: withProvenance(
    z.object({
      dpa: z.boolean(),
      subprocessorList: z.boolean(),
      privacyPolicy: z.boolean(),
    })
  ),
  aiControls: withProvenance(
    z.object({
      zdrOrNoTrainingConfirmed: z.boolean(),
    })
  ),
  pentest: withProvenance(
    z.object({
      reportReviewed: z.boolean(),
      summaryWithin12Months: z.boolean(),
    })
  ),
  bugBountyOrVdp: withProvenance(z.boolean()),
  companyMaturity: withProvenance(
    z.object({
      minimalWebPresence: z.boolean(),
      youngSmallNoCertifications: z.boolean(),
    })
  ),
});

export type RiskFactors = z.infer<typeof riskFactorsSchema>;
export type RiskFactorsInput = z.input<typeof riskFactorsSchema>;

// ---------------------------------------------------------------------------
// Result types
// ---------------------------------------------------------------------------

export type ScoreStage = "inherent" | "residual";

export type BreakdownCategory = "classification" | "access" | "exposure" | "threat" | "gap" | "credit";

export type BreakdownEntry = {
  stage: ScoreStage;
  category: BreakdownCategory;
  rule: string;
  factor: string;
  points: number;
  provenance: string;
};

export type FloorEntry = {
  stage: ScoreStage;
  rule: string;
  appliedAt: number;
  binding: boolean;
};

export type LoweringConditions = {
  assuranceReviewed: boolean;
  cleanHistory: boolean;
  pentestOrBugBounty: boolean;
  aiZdrConfirmed: boolean;
  allMet: boolean;
};

export type StageScore = {
  score: number;
  arithmetic: number;
  band: RiskBand;
};

export type NextReassessment = {
  date: string;
  months: number;
  basis: string;
};

export type RiskScoreResult = {
  version: string;
  assessedOn: string;
  inherent: StageScore;
  residual: StageScore;
  breakdown: BreakdownEntry[];
  floors: FloorEntry[];
  loweringConditions: LoweringConditions;
  topDrivers: BreakdownEntry[];
  findings: string[];
  nextReassessment: NextReassessment;
};

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

function clamp(score: number): number {
  return Math.min(100, Math.max(0, score));
}

function providerLabel(provider: AssuranceProvider | undefined): string {
  if (provider === undefined) {
    return "issuing firm not recorded";
  }
  return provider.platform === undefined ? provider.name : `${provider.name} via ${provider.platform}`;
}

type AssuranceEvaluation = {
  kind: "soc2" | "iso27001";
  found: boolean;
  reviewed: boolean;
  notReviewedGap: boolean;
  anyReportRead: boolean;
  staleDetail?: string;
  status: AuditorStatus;
  credit: number;
  satisfiesLowering: boolean;
  label: string;
  provenance: string;
  concern?: string;
};

function evaluateSoc2(soc2: RiskFactors["assurance"]["soc2"], assessedOn: string): AssuranceEvaluation {
  const status: AuditorStatus = soc2.provider?.status ?? "unknown";
  const age = soc2.value === "reviewed" ? soc2ReportAge(soc2, assessedOn) : undefined;
  const stale = age !== undefined && !age.current;
  const qualified = soc2.unqualified === false;
  const unaddressedExceptions = soc2.exceptionsWithoutManagementResponse === true;
  const reviewed =
    soc2.value === "reviewed" && !qualified && !unaddressedExceptions && status !== "not-reputable" && !stale;

  return {
    kind: "soc2",
    found: soc2.value !== "not-found",
    reviewed,
    notReviewedGap:
      soc2.value === "found-not-reviewed" || (soc2.value === "reviewed" && (qualified || stale)),
    anyReportRead: soc2.value === "summary-reviewed" || (soc2.value === "reviewed" && !stale),
    ...(stale && age !== undefined ? { staleDetail: `SOC 2 report not current (${age.detail})` } : {}),
    status,
    credit: !reviewed
      ? 0
      : status === "unknown"
        ? RISK_SCORE_WEIGHTS.controlCredits.assuranceReviewedUnknownAuditor
        : RISK_SCORE_WEIGHTS.controlCredits.assuranceReviewed,
    satisfiesLowering: reviewed && status !== "unknown",
    label: `SOC 2 Type II (${providerLabel(soc2.provider)})`,
    provenance: soc2.provenance,
    ...(soc2.provider?.concern === undefined ? {} : { concern: soc2.provider.concern }),
  };
}

function evaluateIso(iso: RiskFactors["assurance"]["iso27001"], assessedOn: string): AssuranceEvaluation {
  const unaccredited = iso.accreditedIssuer === false;
  const status: AuditorStatus = unaccredited ? "not-reputable" : (iso.provider?.status ?? "unknown");
  const age = iso.value === "verified-in-scope" ? isoCertificateAge(iso, assessedOn) : undefined;
  const stale = age !== undefined && !age.current;
  const reviewed = iso.value === "verified-in-scope" && status !== "not-reputable" && !stale;

  return {
    kind: "iso27001",
    found: iso.value !== "not-found",
    reviewed,
    notReviewedGap: iso.value === "found-not-verified" || stale,
    anyReportRead: iso.value === "verified-in-scope" && !stale,
    ...(stale && age !== undefined ? { staleDetail: `ISO 27001 certificate not current (${age.detail})` } : {}),
    status,
    credit: !reviewed
      ? 0
      : status === "unknown"
        ? RISK_SCORE_WEIGHTS.controlCredits.assuranceReviewedUnknownAuditor
        : RISK_SCORE_WEIGHTS.controlCredits.assuranceReviewed,
    satisfiesLowering: reviewed && status !== "unknown",
    label: `ISO 27001 (${providerLabel(iso.provider)})`,
    provenance: iso.provenance,
    ...(iso.provider?.concern !== undefined
      ? { concern: iso.provider.concern }
      : unaccredited
        ? { concern: "issuer is not accredited by an IAF MLA signatory" }
        : {}),
  };
}

export function nextReassessmentFor(args: {
  assessedOn: string;
  tier: 1 | 2;
  residual: RiskBand;
}): NextReassessment {
  const months =
    args.tier === 1 || args.residual === "HIGH"
      ? RISK_SCORE_WEIGHTS.reassessmentMonths.tier1OrHigh
      : RISK_SCORE_WEIGHTS.reassessmentMonths.standard;
  const basis = args.tier === 1 ? "Tier 1" : args.residual === "HIGH" ? "HIGH residual" : `${args.residual} residual`;
  return {
    date: addMonths(args.assessedOn, months),
    months,
    basis,
  };
}

/** Score a vendor from provenance-backed factors. Pure and deterministic. */
export function scoreVendorRisk(
  input: RiskFactorsInput,
  options: { assessedOn: string }
): RiskScoreResult {
  const factors = riskFactorsSchema.parse(input);
  if (parseIsoDay(options.assessedOn) === undefined) {
    throw new Error(`assessedOn must be a valid YYYY-MM-DD date, got "${options.assessedOn}"`);
  }
  const assessedOn = options.assessedOn;
  const w = RISK_SCORE_WEIGHTS;
  const breakdown: BreakdownEntry[] = [];
  const floors: FloorEntry[] = [];
  const findings: string[] = [];

  const publicNoAccess =
    factors.tier.value === 2 &&
    factors.dataClassification.value === "public" &&
    factors.accessDepth.value === "none";

  // ----- Inherent ---------------------------------------------------------
  breakdown.push({
    stage: "inherent",
    category: "classification",
    rule: `inherent.data-classification.${factors.dataClassification.value}`,
    factor: `Data classification: ${factors.dataClassification.value}`,
    points: w.inherent.dataClassification[factors.dataClassification.value],
    provenance: factors.dataClassification.provenance,
  });
  const accessPoints = w.inherent.accessDepth[factors.accessDepth.value];
  if (accessPoints !== 0) {
    breakdown.push({
      stage: "inherent",
      category: "access",
      rule: `inherent.access-depth.${factors.accessDepth.value}`,
      factor: `Access depth: ${factors.accessDepth.value}`,
      points: accessPoints,
      provenance: factors.accessDepth.provenance,
    });
  }
  if (factors.subprocessorOrAiProvider.value) {
    breakdown.push({
      stage: "inherent",
      category: "exposure",
      rule: "inherent.subprocessor-or-ai-provider",
      factor: "Subprocessor under customer terms or AI model / inference provider",
      points: w.inherent.subprocessorOrAiProvider,
      provenance: factors.subprocessorOrAiProvider.provenance,
    });
  }

  const inherentArithmetic = breakdown.reduce((sum, entry) => sum + entry.points, 0);
  let inherentScore = clamp(inherentArithmetic);
  if (factors.tier.value === 1 || factors.dataClassification.value === "confidential") {
    const binding = inherentScore < w.inherent.highFloor;
    floors.push({
      stage: "inherent",
      rule: factors.tier.value === 1 ? "inherent-high.tier-1" : "inherent-high.confidential-data",
      appliedAt: w.inherent.highFloor,
      binding,
    });
    inherentScore = Math.max(inherentScore, w.inherent.highFloor);
  }
  const inherentBand = bandForScore(inherentScore);

  // ----- Residual: threat signals -----------------------------------------
  const residualEntries: BreakdownEntry[] = [];
  const highTriggers: string[] = [];
  const raiseOneStepTriggers: string[] = [];
  const { threatSignals } = factors;

  if (threatSignals.breachWithin3Years.value) {
    residualEntries.push({
      stage: "residual",
      category: "threat",
      rule: "threat.breach-within-3-years",
      factor: "Breach or material security incident within 3 years",
      points: w.threatSignals.breachWithin3Years,
      provenance: threatSignals.breachWithin3Years.provenance,
    });
    (publicNoAccess ? raiseOneStepTriggers : highTriggers).push("breach-within-3-years");
  }
  if (threatSignals.activeRegulatoryEnforcement.value) {
    residualEntries.push({
      stage: "residual",
      category: "threat",
      rule: "threat.active-regulatory-enforcement",
      factor: "Active regulatory enforcement",
      points: w.threatSignals.activeRegulatoryEnforcement,
      provenance: threatSignals.activeRegulatoryEnforcement.provenance,
    });
    (publicNoAccess ? raiseOneStepTriggers : highTriggers).push("active-regulatory-enforcement");
  }
  if (threatSignals.kevMatch.value !== "none") {
    residualEntries.push({
      stage: "residual",
      category: "threat",
      rule: "threat.kev-match",
      factor: "CISA KEV entry on this vendor's product",
      points: w.threatSignals.kevMatch,
      provenance: threatSignals.kevMatch.provenance,
    });
    highTriggers.push("kev-match");
    if (threatSignals.kevMatch.value === "match-ransomware") {
      residualEntries.push({
        stage: "residual",
        category: "threat",
        rule: "threat.kev-known-ransomware-use",
        factor: "KEV entry has known ransomware campaign use",
        points: w.threatSignals.kevKnownRansomwareUse,
        provenance: threatSignals.kevMatch.provenance,
      });
    }
  }
  if (threatSignals.epss.value === "high") {
    residualEntries.push({
      stage: "residual",
      category: "threat",
      rule: "threat.epss-high",
      factor: "EPSS >= 0.70 or percentile >= 0.95 on a vendor-product CVE",
      points: w.threatSignals.epssHigh,
      provenance: threatSignals.epss.provenance,
    });
    highTriggers.push("epss-high");
  } else if (threatSignals.epss.value === "notable") {
    residualEntries.push({
      stage: "residual",
      category: "threat",
      rule: "threat.epss-notable",
      factor: "EPSS 0.20-0.70 on a vendor-product CVE",
      points: w.threatSignals.epssNotable,
      provenance: threatSignals.epss.provenance,
    });
    raiseOneStepTriggers.push("epss-notable");
  }

  // ----- Residual: assurance evidence & auditor trust ---------------------
  const soc2 = evaluateSoc2(factors.assurance.soc2, assessedOn);
  const iso = evaluateIso(factors.assurance.iso27001, assessedOn);
  const notReputable = [soc2, iso].filter((ev) => ev.found && ev.status === "not-reputable");
  const anyReviewed = soc2.reviewed || iso.reviewed;

  if (!soc2.found && !iso.found) {
    residualEntries.push({
      stage: "residual",
      category: "gap",
      rule: "gap.no-soc2-or-iso",
      factor: "Neither SOC 2 nor ISO 27001 found",
      points: w.controlGaps.noSoc2OrIso,
      provenance: `${factors.assurance.soc2.provenance}; ${factors.assurance.iso27001.provenance}`,
    });
    if (inherentBand === "HIGH") {
      highTriggers.push("inherent-high-without-soc2-or-iso");
    } else {
      raiseOneStepTriggers.push("no-soc2-or-iso");
    }
  } else if (!anyReviewed && notReputable.length === 0 && !soc2.anyReportRead && !iso.anyReportRead && (soc2.notReviewedGap || iso.notReviewedGap)) {
    const detail = soc2.staleDetail ?? iso.staleDetail ?? "report or certificate found but not reviewed";
    residualEntries.push({
      stage: "residual",
      category: "gap",
      rule: "gap.assurance-found-not-reviewed",
      factor: `Assurance found but not reviewed (${detail})`,
      points: w.controlGaps.assuranceFoundNotReviewed,
      provenance: soc2.found ? soc2.provenance : iso.provenance,
    });
    raiseOneStepTriggers.push("assurance-found-not-reviewed");
  }

  for (const ev of [soc2, iso]) {
    if (ev.staleDetail !== undefined && ev.status !== "not-reputable") {
      findings.push(
        `${ev.label}: ${ev.staleDetail}; counts as found-not-reviewed and earns no credit. Request a current report or certificate.`
      );
    }
  }

  if (factors.assurance.soc2.exceptionsWithoutManagementResponse === true) {
    residualEntries.push({
      stage: "residual",
      category: "gap",
      rule: "gap.soc2-exceptions-without-management-response",
      factor: "SOC 2 exceptions without an adequate management response",
      points: w.controlGaps.soc2ExceptionsWithoutManagementResponse,
      provenance: soc2.provenance,
    });
  }

  for (const ev of notReputable) {
    residualEntries.push({
      stage: "residual",
      category: "gap",
      rule: "gap.assurance-from-not-reputable-provider",
      factor: `${ev.label} issued by a not-reputable firm or platform: no assurance credit`,
      points: w.controlGaps.assuranceFromNotReputableProvider,
      provenance: ev.provenance,
    });
    highTriggers.push("assurance-from-not-reputable-provider");
    findings.push(
      `${ev.label}: issuer is not-reputable${ev.concern === undefined ? "" : ` (${ev.concern})`}; report earns no credit and floors residual risk at HIGH.`
    );
  }

  for (const ev of [soc2, iso]) {
    if (!ev.reviewed) {
      continue;
    }
    residualEntries.push({
      stage: "residual",
      category: "credit",
      rule: ev.status === "unknown" ? `credit.${ev.kind}-reviewed-unknown-auditor` : `credit.${ev.kind}-reviewed`,
      factor:
        ev.status === "unknown"
          ? `${ev.label} reviewed (auditor not in registry; half credit)`
          : `${ev.label} reviewed`,
      points: ev.credit,
      provenance: ev.provenance,
    });
    if (ev.status === "unknown") {
      findings.push(
        `${ev.label}: auditor not in the trusted auditor registry; half credit applied and the report alone cannot lower the risk band. Verify against public registers.`
      );
    } else if (ev.status === "conditional") {
      findings.push(
        `${ev.label}: auditor is conditional in the trusted auditor registry${ev.concern === undefined ? "" : ` (${ev.concern})`}; full credit applied because the report was reviewed directly.`
      );
    }
  }

  // ----- Residual: privacy, AI, pentest, maturity, clean history ----------
  const privacy = factors.privacyDocuments.value;
  const privacyComplete = privacy.dpa && privacy.subprocessorList && privacy.privacyPolicy;
  if (factors.handlesPersonalData.value && !privacyComplete) {
    const missing = [
      privacy.dpa ? undefined : "DPA",
      privacy.subprocessorList ? undefined : "subprocessor list",
      privacy.privacyPolicy ? undefined : "privacy policy",
    ].filter((item): item is string => item !== undefined);
    residualEntries.push({
      stage: "residual",
      category: "gap",
      rule: "gap.privacy-documents-missing",
      factor: `Missing privacy documentation for personal data (${missing.join(", ")})`,
      points: w.controlGaps.privacyDocumentsMissing,
      provenance: factors.privacyDocuments.provenance,
    });
    raiseOneStepTriggers.push("privacy-documents-missing");
  } else if (factors.handlesPersonalData.value && privacyComplete) {
    residualEntries.push({
      stage: "residual",
      category: "credit",
      rule: "credit.privacy-documents-complete",
      factor: "Privacy documentation complete (DPA, subprocessor list, privacy policy)",
      points: w.controlCredits.privacyDocumentsComplete,
      provenance: factors.privacyDocuments.provenance,
    });
  }

  if (factors.aiVendor.value) {
    if (factors.aiControls.value.zdrOrNoTrainingConfirmed) {
      residualEntries.push({
        stage: "residual",
        category: "credit",
        rule: "credit.ai-zdr-or-no-training",
        factor: "AI zero data retention or contractual no-training confirmed",
        points: w.controlCredits.zdrOrNoTrainingConfirmed,
        provenance: factors.aiControls.provenance,
      });
    } else {
      residualEntries.push({
        stage: "residual",
        category: "gap",
        rule: "gap.ai-vendor-without-zdr",
        factor: "AI vendor without confirmed zero data retention or contractual no-training",
        points: w.controlGaps.aiVendorWithoutZdr,
        provenance: factors.aiControls.provenance,
      });
      if (inherentBand !== "LOW") {
        highTriggers.push("ai-vendor-without-zdr");
      }
    }
  }

  const hasPentest = factors.pentest.value.reportReviewed || factors.pentest.value.summaryWithin12Months;
  if (factors.pentest.value.reportReviewed) {
    residualEntries.push({
      stage: "residual",
      category: "credit",
      rule: "credit.pentest-report-reviewed",
      factor: "Penetration test report reviewed within 12 months",
      points: w.controlCredits.pentestReportReviewed,
      provenance: factors.pentest.provenance,
    });
  }
  if (factors.bugBountyOrVdp.value) {
    residualEntries.push({
      stage: "residual",
      category: "credit",
      rule: "credit.bug-bounty-or-vdp",
      factor: "Bug bounty or vulnerability disclosure program",
      points: w.controlCredits.bugBountyOrVdp,
      provenance: factors.bugBountyOrVdp.provenance,
    });
  }
  if (!hasPentest && !factors.bugBountyOrVdp.value) {
    residualEntries.push({
      stage: "residual",
      category: "gap",
      rule: "gap.no-pentest-and-no-bug-bounty",
      factor: "No recent penetration test and no vulnerability disclosure program",
      points: w.controlGaps.noPentestAndNoBugBounty,
      provenance: `${factors.pentest.provenance}; ${factors.bugBountyOrVdp.provenance}`,
    });
  }

  if (factors.companyMaturity.value.minimalWebPresence || factors.companyMaturity.value.youngSmallNoCertifications) {
    residualEntries.push({
      stage: "residual",
      category: "gap",
      rule: "gap.company-maturity",
      factor: "Minimal web presence or under 2 years old and under 50 employees with no certifications",
      points: w.controlGaps.companyMaturity,
      provenance: factors.companyMaturity.provenance,
    });
    (publicNoAccess ? raiseOneStepTriggers : highTriggers).push("company-maturity");
  }

  const cleanHistory =
    !threatSignals.breachWithin3Years.value &&
    threatSignals.kevMatch.value === "none" &&
    threatSignals.epss.value === "none";
  if (cleanHistory) {
    residualEntries.push({
      stage: "residual",
      category: "credit",
      rule: "credit.clean-history",
      factor: "Clean 3-year history (no breach, no CISA KEV match, no EPSS >= 0.20)",
      points: w.controlCredits.cleanHistory,
      provenance: `${threatSignals.breachWithin3Years.provenance}; ${threatSignals.kevMatch.provenance}; ${threatSignals.epss.provenance}`,
    });
  }

  breakdown.push(...residualEntries);

  // ----- Lowering conditions & policy floors ------------------------------
  const loweringConditions: LoweringConditions = {
    assuranceReviewed: soc2.satisfiesLowering || iso.satisfiesLowering,
    cleanHistory,
    pentestOrBugBounty: hasPentest || factors.bugBountyOrVdp.value,
    aiZdrConfirmed: !factors.aiVendor.value || factors.aiControls.value.zdrOrNoTrainingConfirmed,
    allMet: false,
  };
  loweringConditions.allMet =
    loweringConditions.assuranceReviewed &&
    loweringConditions.cleanHistory &&
    loweringConditions.pentestOrBugBounty &&
    loweringConditions.aiZdrConfirmed;

  const residualDelta = residualEntries.reduce((sum, entry) => sum + entry.points, 0);
  const residualArithmetic = inherentScore + residualDelta;
  let residualScore = clamp(residualArithmetic);

  const applyFloor = (rule: string, appliedAt: number) => {
    const binding = residualScore < appliedAt;
    floors.push({ stage: "residual", rule, appliedAt, binding });
    if (binding) {
      residualScore = appliedAt;
    }
  };

  for (const trigger of highTriggers) {
    applyFloor(`high-trigger.${trigger}`, BAND_FLOORS.HIGH);
  }
  if (highTriggers.length === 0 && raiseOneStepTriggers.length > 0) {
    const targetBand = loweringConditions.allMet ? inherentBand : bandAbove(inherentBand);
    for (const trigger of raiseOneStepTriggers) {
      applyFloor(`raise-one-step.${trigger}`, BAND_FLOORS[targetBand]);
    }
  }
  if (highTriggers.length === 0 && raiseOneStepTriggers.length === 0) {
    if (!loweringConditions.allMet) {
      applyFloor("lowering-conditions-not-met", BAND_FLOORS[inherentBand]);
    } else {
      applyFloor("max-one-band-lowering", BAND_FLOORS[bandBelow(inherentBand)]);
    }
  }

  const residualBand = bandForScore(residualScore);
  const topDrivers = [...breakdown]
    .sort((a, b) => Math.abs(b.points) - Math.abs(a.points))
    .slice(0, 3);

  const nextReassessment = nextReassessmentFor({
    assessedOn,
    tier: factors.tier.value,
    residual: residualBand,
  });

  return {
    version: RISK_SCORE_VERSION,
    assessedOn,
    inherent: { score: inherentScore, arithmetic: inherentArithmetic, band: inherentBand },
    residual: { score: residualScore, arithmetic: residualArithmetic, band: residualBand },
    breakdown,
    floors,
    loweringConditions,
    topDrivers,
    findings,
    nextReassessment,
  };
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

export function formatBandWithScore(stage: StageScore): string {
  return `${stage.band} (${stage.score}/100)`;
}

export function formatRatingLines(result: RiskScoreResult, tier: 1 | 2): string {
  const tierLabel = tier === 1 ? "Tier 1 - Subprocessor" : "Tier 2 - Business supporting vendor";
  return [
    `Vendor Tier: ${tierLabel}`,
    `Inherent Risk: ${formatBandWithScore(result.inherent)}`,
    `Risk Rating (residual): ${formatBandWithScore(result.residual)} (score version ${result.version})`,
    `Next Reassessment: ${result.nextReassessment.date} (${result.nextReassessment.months} months — ${result.nextReassessment.basis})`,
  ].join("\n");
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

export function formatBreakdownTable(result: RiskScoreResult): string {
  const rows = result.breakdown.map((entry) => {
    const sign = entry.points > 0 ? `+${entry.points}` : `${entry.points}`;
    return `| ${entry.stage} | ${escapeCell(entry.factor)} | ${sign} | ${escapeCell(entry.provenance)} |`;
  });
  const bindingFloors = result.floors
    .filter((f) => f.binding)
    .map((f) => `| ${f.stage} | Floor: \`${f.rule}\` | >= ${f.appliedAt} | Policy floor |`);
  return [
    "| Stage | Factor | Points | Provenance |",
    "| --- | --- | ---: | --- |",
    ...rows,
    ...bindingFloors,
  ].join("\n");
}

export function formatTopDrivers(result: RiskScoreResult): string {
  return result.topDrivers
    .map((entry) => {
      const sign = entry.points > 0 ? `+${entry.points}` : `${entry.points}`;
      return `${entry.factor} (${sign})`;
    })
    .join("; ");
}
