# Meridian Vendor Security Policy (demo edition)

Fictional policy for the demo. Rewrite it for your organization.

## 1. Tiers

**Tier 1, Subprocessor.** The vendor does at least one of:

- processes or can access customer data, customer financial records, or
  source code
- provides cloud infrastructure, AI models, or inference used by Ledgerline
- acts as a subprocessor under Meridian's customer data processing terms

**Tier 2, Business supporting vendor.** Everything else: HR, finance,
productivity, internal tooling, marketing, and vendors that only see
employee data or public data.

The intake "Data sensitivity" field is an input to tiering, not the answer.
Confidential, customer data, source code, or secrets means check the Tier 1
criteria first. Internal or Public usually means Tier 2.

## 2. Inherent risk (what is at stake)

Scores run from **0 to 100** (higher is riskier) across three bands:
**LOW (0–33)**, **MEDIUM (34–66)**, and **HIGH (67–100)**. The
`compute_risk_score` tool computes inherent and residual scores
deterministically from provenance-backed factors so the same evidence
always yields the same score and band.

- **HIGH (67–100)**: Tier 1, or Confidential data, or customer data, source
  code, secrets, or production access
- **MEDIUM (34–66)**: Internal data, employee personal data, internal
  tooling, SSO-connected SaaS with no customer data
- **LOW (0–33)**: Public or marketing data, no integration, no credentials

## 3. Residual rating (start at inherent, then adjust)

Raise to HIGH regardless of inherent when any of these is true:

- a breach or material security incident in the last 3 years
- active regulatory enforcement
- a CISA Known Exploited Vulnerabilities entry on this vendor's own product
- EPSS at or above 0.70 (or percentile at or above 0.95) on a CVE in this
  vendor's product
- an AI vendor that cannot show zero data retention or a contractual
  no-training commitment, when inherent is MEDIUM or HIGH
- minimal web presence, or under 2 years old and under 50 employees with
  no certifications
- inherent HIGH with neither SOC 2 nor ISO 27001 evidence
- a SOC 2 report or ISO 27001 certificate issued by a **not-reputable**
  auditor, unaccredited ISO certification body, or not-reputable compliance
  platform (per `company/vendors/auditors.json`)

Raise one step (MEDIUM to HIGH, LOW to MEDIUM) when:

- neither SOC 2 nor ISO 27001 was found and inherent is not already HIGH
- a trust center exists but no report was reviewed, or the report is stale
  (SOC 2 period ended more than 12 months ago without a qualifying bridge
  letter, or ISO 27001 certificate expired)
- EPSS between 0.20 and 0.70 on a vendor-product CVE with no other HIGH
  trigger
- the subprocessor list, DPA, or privacy policy cannot be found for a vendor
  that handles personal data

Lower one step (HIGH to MEDIUM, MEDIUM to LOW), at most once, only when all
of these hold with provenance from a reviewed document:

- current SOC 2 Type II reviewed with an unqualified opinion and no
  unaddressed exceptions, or current ISO 27001 certificate verified with
  scope covering the service, issued by a **trusted** or **conditional**
  auditor in `company/vendors/auditors.json` (an **unknown** auditor earns
  half credit and cannot lower the band alone)
- no incidents in 3 years, no KEV match, no EPSS at or above 0.20 on a
  vendor-product CVE
- a penetration test summary within 12 months, or a bug bounty or
  vulnerability disclosure program
- for AI vendors, zero data retention or contractual no-training confirmed
  in a document

Never lower two steps. Inherent HIGH can end at MEDIUM residual, never LOW.

## 4. Reassessment cadence

- Tier 1 or any HIGH residual: 12 months
- Tier 2 with MEDIUM or LOW residual: 24 months
- A breach, a KEV entry, or a change in data access reopens the assessment
  early

## 5. Dedup

A vendor assessed in the last 30 days is not reassessed on a new intake.
Point the requester at the existing assessment.

## 6. What the agent may never do

- email or contact vendors
- sign contracts, MSAs, DPAs, or custom NDAs
- enter payment details or create accounts on the vendor's behalf
- state a certification, incident, or vulnerability as fact without a source
