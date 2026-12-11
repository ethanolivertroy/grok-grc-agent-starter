/**
 * Trusted auditor registry: schema, conservative name normalization, and
 * per-evidence-type lookup.
 *
 * The registry (`company/vendors/auditors.json`) is a human-curated list of
 * SOC 2 CPA firms, ISO 27001 certification bodies, security assessors, and
 * compliance platforms with a status the risk-scoring engine consumes
 * (`trusted`, `conditional`, `not-reputable`, or `unknown`).
 *
 * Lookup is exact on a conservative normalized key (name or alias). It does
 * no fuzzy guessing, so a near-miss never maps an unknown firm onto a trusted
 * one. Entries that share a key or set `matchRequires: "name-and-location"`
 * match only when the caller supplies a location that agrees.
 */

import { readFileSync } from "node:fs";
import { z } from "zod";
import { companyPath } from "./company.js";

export const AUDITOR_STATUSES = ["trusted", "conditional", "not-reputable", "unknown"] as const;
export type AuditorStatus = (typeof AUDITOR_STATUSES)[number];

export const AUDITOR_KINDS = [
  "cpa-firm",
  "iso-certification-body",
  "compliance-platform",
  "assessor",
] as const;
export type AuditorKind = (typeof AUDITOR_KINDS)[number];

export const AUDITOR_PROGRAMS = [
  "cpa-firm",
  "iso-cb",
  "fedramp-3pao",
  "pci-qsa",
  "hitrust-assessor",
  "pcaob-registered",
] as const;
export type AuditorProgram = (typeof AUDITOR_PROGRAMS)[number];

export const EVIDENCE_TYPES = ["soc2", "iso27001", "other"] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
const url = z.string().url();

export const auditorSourceSchema = z.object({
  list: z.string().min(1),
  url,
  checkedOn: isoDate,
  result: z.string().min(1),
});

export const auditorConcernSchema = z.object({
  kind: z.enum(["internal-decision", "public-report", "disciplinary", "data-quality"]),
  summary: z.string().min(1),
  sources: z.array(z.string().min(1)).min(1),
  recordedOn: isoDate,
});

export const auditorLocationSchema = z.object({
  city: z.string().min(1).optional(),
  state: z.string().min(1).optional(),
  country: z.string().min(1).optional(),
});
export type AuditorLocation = z.infer<typeof auditorLocationSchema>;

export const auditorAccreditationSchema = z
  .object({
    aicpaPeerReview: z
      .object({
        result: z.enum(["pass", "pass-with-deficiencies", "fail", "terminated", "enrolled", "not-enrolled"]),
        date: z.string().min(1).optional(),
        url: url.optional(),
        detail: z.string().min(1).optional(),
      })
      .optional(),
    nasbaFirmLicense: z
      .object({
        status: z.string().min(1),
        state: z.string().min(1).optional(),
        checkedOn: isoDate.optional(),
        url: url.optional(),
      })
      .optional(),
    isoAccreditation: z
      .object({
        accreditationBody: z.string().min(1),
        iafMlaCoversIsms: z.boolean(),
        standards: z.array(z.string().min(1)),
        certSearchId: z.string().min(1),
        url,
      })
      .optional(),
  })
  .strict();

export const auditorEntrySchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "kebab-case id"),
    name: z.string().min(1),
    aliases: z.array(z.string().min(1)),
    kind: z.array(z.enum(AUDITOR_KINDS)).min(1),
    status: z.enum(AUDITOR_STATUSES),
    programs: z.array(z.enum(AUDITOR_PROGRAMS)),
    accreditation: auditorAccreditationSchema,
    evidence: z.array(url),
    sources: z.array(auditorSourceSchema),
    concerns: z.array(auditorConcernSchema),
    location: auditorLocationSchema.optional(),
    matchRequires: z.enum(["name", "name-and-location"]).default("name"),
    founded: z.string().regex(/^\d{4}(?:-\d{2}){0,2}$/, "YYYY, YYYY-MM, or YYYY-MM-DD").optional(),
    reviewedBy: z.string().min(1),
    reviewedOn: isoDate,
    nextReview: isoDate,
    notes: z.string().min(1).optional(),
  })
  .strict()
  .superRefine((entry, ctx) => {
    const review = entry.accreditation.aicpaPeerReview?.result;
    if (entry.status === "trusted" && (review === "fail" || review === "terminated")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["status"],
        message: `${entry.id}: a firm with a ${review} peer review cannot be trusted`,
      });
    }
    if (entry.status === "not-reputable" && entry.concerns.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["concerns"],
        message: `${entry.id}: a not-reputable entry needs at least one cited concern`,
      });
    }
    if (entry.status === "conditional" && entry.concerns.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["concerns"],
        message: `${entry.id}: a conditional entry needs at least one cited concern`,
      });
    }
    if (entry.nextReview <= entry.reviewedOn) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["nextReview"],
        message: `${entry.id}: nextReview must be after reviewedOn`,
      });
    }
  });

export type AuditorEntry = z.infer<typeof auditorEntrySchema>;

export const auditorRegistrySchema = z
  .object({
    version: z.literal(1),
    updatedAt: isoDate,
    entries: z.array(auditorEntrySchema),
  })
  .strict();

export type AuditorRegistry = z.infer<typeof auditorRegistrySchema>;

// ---------------------------------------------------------------------------
// Normalization
// ---------------------------------------------------------------------------

/**
 * Legal and generic suffix tokens stripped from the end of a name, repeatedly.
 * Deliberately conservative: words like "associates", "partners", "group",
 * "advisory", "compliance", and "assurance" stay because they distinguish
 * sister entities.
 */
const SUFFIX_PHRASES: readonly string[] = [
  "certified public accountants",
  "certified public accountant",
  "chartered accountants",
  "professional corporation",
  "professional association",
  "a professional association",
  "a professional corporation",
  "and company",
  "and co",
  "cpas",
  "cpa",
  "llc",
  "l l c",
  "llp",
  "l l p",
  "pllc",
  "lp",
  "inc",
  "incorporated",
  "ltd",
  "limited",
  "pc",
  "p c",
  "pa",
  "p a",
  "co",
  "company",
  "corp",
  "corporation",
  "gmbh",
  "ag",
  "sa",
  "s a",
  "plc",
  "pty",
  "pvt",
].sort((a, b) => b.length - a.length);

const ALIAS_PARENTHETICAL =
  /^(?:formerly|fka|f\/k\/a|dba|d\/b\/a|previously|now|also known as|aka|a\/k\/a|part of|acquired by)\b:?\s*(.+)$/i;

/** Split a printed name into primary name and aliases hidden in parentheticals. */
export function splitAuditorName(raw: string): { name: string; aliases: string[] } {
  const aliases: string[] = [];
  const name = raw
    .replace(/\(([^)]*)\)/g, (_match, inner: string) => {
      const alias = inner.trim().match(ALIAS_PARENTHETICAL)?.[1]?.trim();
      if (alias !== undefined && alias.length > 0) {
        aliases.push(alias);
      }
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();
  return { name, aliases };
}

export function normalizePlainText(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[&+]/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Conservative normalized key: lowercase, accents stripped, `&`/`+` -> `and`,
 * punctuation removed, leading `the` removed, trailing legal suffixes removed.
 */
export function normalizeAuditorName(raw: string): string {
  const { name } = splitAuditorName(raw);
  let key = normalizePlainText(name).replace(/^the /, "");
  for (;;) {
    const phrase = SUFFIX_PHRASES.find((candidate) => key !== candidate && key.endsWith(` ${candidate}`));
    if (phrase === undefined) {
      return key;
    }
    key = key.slice(0, -phrase.length - 1).trim();
  }
}

export function entryKeys(entry: Pick<AuditorEntry, "name" | "aliases">): string[] {
  const keys = new Set<string>();
  for (const printed of [entry.name, ...entry.aliases]) {
    const { name, aliases } = splitAuditorName(printed);
    for (const candidate of [name, ...aliases]) {
      const key = normalizeAuditorName(candidate);
      if (key.length > 0) {
        keys.add(key);
      }
    }
  }
  return [...keys];
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

export function loadAuditorRegistry(filePath = companyPath("vendors", "auditors.json")): AuditorRegistry {
  return auditorRegistrySchema.parse(JSON.parse(readFileSync(filePath, "utf8")));
}

// ---------------------------------------------------------------------------
// Per-evidence-type status & lookup
// ---------------------------------------------------------------------------

export const VERIFY_NEXT_STEPS: ReadonlyArray<{ check: string; url: string; records: string }> = [
  {
    check: "AICPA Peer Review Public File (for SOC 2 signers: enrollment, latest accepted review, termination status)",
    url: "https://peerreview.aicpa.org/public_file_search.html",
    records: "enrolled or not; date and result of latest accepted review; termination status",
  },
  {
    check: "NASBA Accountancy Licensee Database firm search (active state CPA firm license)",
    url: "https://ald.nasba.org/search/firm",
    records: "license status, state, expiry",
  },
  {
    check: "IAF CertSearch (for ISO 27001 issuers: certificate, issuing body, accreditation body, validity)",
    url: "https://www.iafcertsearch.org/",
    records: "certificate found or not; accreditation body; standard and scope; validity",
  },
];

/**
 * Trust is granted per evidence type:
 * - `soc2`: requires CPA firm + AICPA peer review pass (and registry status `trusted`)
 * - `iso27001`: requires IAF MLA accreditation for ISMS (and registry status `trusted`)
 * - `other`: compliance platforms, pentest firms, etc. — never returns `trusted`
 * `not-reputable` and `conditional` apply across every evidence type.
 */
export function statusForEvidenceType(entry: AuditorEntry, evidenceType: EvidenceType): AuditorStatus {
  if (entry.status === "not-reputable" || entry.status === "conditional" || entry.status === "unknown") {
    return entry.status;
  }
  if (evidenceType === "soc2") {
    const isCpa = entry.kind.includes("cpa-firm") || entry.programs.includes("cpa-firm");
    const peerPass = entry.accreditation.aicpaPeerReview?.result === "pass";
    return isCpa && peerPass ? "trusted" : "unknown";
  }
  if (evidenceType === "iso27001") {
    const iso = entry.accreditation.isoAccreditation;
    const accredited = iso?.iafMlaCoversIsms === true && iso.standards.some((s) => /27001/.test(s));
    return accredited ? "trusted" : "unknown";
  }
  return "unknown";
}

function locationMatches(entry: AuditorEntry, rawLocation: string | undefined): boolean {
  if (rawLocation === undefined || rawLocation.trim() === "" || entry.location === undefined) {
    return false;
  }
  const tokens = new Set(normalizePlainText(rawLocation).split(" ").filter(Boolean));
  const city = entry.location.city ? normalizePlainText(entry.location.city) : undefined;
  const state = entry.location.state ? normalizePlainText(entry.location.state) : undefined;
  const country = entry.location.country ? normalizePlainText(entry.location.country) : undefined;
  const cityHit = city !== undefined && normalizePlainText(rawLocation).includes(city);
  const stateHit = state !== undefined && tokens.has(state);
  const countryHit = country !== undefined && tokens.has(country);
  if (city !== undefined && state !== undefined) {
    return cityHit || stateHit;
  }
  return cityHit || stateHit || countryHit;
}

export type AuditorLookupResult = {
  query: string;
  normalizedKey: string;
  evidenceType: EvidenceType;
  matched: boolean;
  status: AuditorStatus;
  statusByEvidence?: { soc2: AuditorStatus; iso27001: AuditorStatus };
  reason: string;
  entry?: AuditorEntry;
  candidates?: Array<{ id: string; name: string; location?: AuditorLocation }>;
  verifyNextSteps?: ReadonlyArray<{ check: string; url: string; records: string }>;
};

export function lookupAuditor(
  registry: AuditorRegistry,
  name: string,
  options: { evidenceType: EvidenceType; location?: string }
): AuditorLookupResult {
  const { evidenceType, location } = options;
  const normalizedKey = normalizeAuditorName(name);
  if (normalizedKey === "") {
    return {
      query: name,
      normalizedKey,
      evidenceType,
      matched: false,
      status: "unknown",
      reason: "Input normalized to an empty key; treat as unknown and verify manually.",
      verifyNextSteps: VERIFY_NEXT_STEPS,
    };
  }

  const matches = registry.entries.filter((entry) => entryKeys(entry).includes(normalizedKey));
  if (matches.length === 0) {
    return {
      query: name,
      normalizedKey,
      evidenceType,
      matched: false,
      status: "unknown",
      reason: `No entry in the trusted auditor registry matched "${normalizedKey}". Verify using public accreditation registers.`,
      verifyNextSteps: VERIFY_NEXT_STEPS,
    };
  }

  let selected: AuditorEntry | undefined;
  if (matches.length === 1 && matches[0]!.matchRequires === "name") {
    selected = matches[0];
  } else {
    const byLocation = matches.filter((entry) => locationMatches(entry, location));
    if (byLocation.length === 1) {
      selected = byLocation[0];
    } else {
      return {
        query: name,
        normalizedKey,
        evidenceType,
        matched: false,
        status: "unknown",
        reason:
          location === undefined || location.trim() === ""
            ? `Matched ${matches.length} registry entry/entries requiring location confirmation. Pass city/state from the report to disambiguate.`
            : `Location "${location}" did not uniquely match one of the ${matches.length} candidates for "${normalizedKey}".`,
        candidates: matches.map((m) => ({
          id: m.id,
          name: m.name,
          ...(m.location === undefined ? {} : { location: m.location }),
        })),
        verifyNextSteps: VERIFY_NEXT_STEPS,
      };
    }
  }

  const status = statusForEvidenceType(selected, evidenceType);
  const statusByEvidence = {
    soc2: statusForEvidenceType(selected, "soc2"),
    iso27001: statusForEvidenceType(selected, "iso27001"),
  };

  let reason: string;
  if (status === "trusted") {
    reason = `Matched "${selected.name}" (${selected.id}); trusted for ${evidenceType}.`;
  } else if (status === "not-reputable") {
    reason = `Matched "${selected.name}" (${selected.id}); not-reputable: ${selected.concerns.map((c) => c.summary).join("; ")}`;
  } else if (status === "conditional") {
    reason = `Matched "${selected.name}" (${selected.id}); conditional: ${selected.concerns.map((c) => c.summary).join("; ")}`;
  } else if (selected.status === "trusted") {
    reason = `Matched "${selected.name}" (${selected.id}), which is not accredited for ${evidenceType} (soc2=${statusByEvidence.soc2}, iso27001=${statusByEvidence.iso27001}).`;
  } else {
    reason = `Matched "${selected.name}" (${selected.id}), currently status=unknown in the registry. Verify using public accreditation registers.`;
  }

  return {
    query: name,
    normalizedKey,
    evidenceType,
    matched: true,
    status,
    statusByEvidence,
    reason,
    entry: selected,
    ...(status === "unknown" ? { verifyNextSteps: VERIFY_NEXT_STEPS } : {}),
  };
}
