---
description: Use after kev-epss (and verify-auditor when an issuer is named). Collect provenance-backed factors and call compute_risk_score to get the deterministic 0-100 score, band, breakdown table, and next reassessment date.
---

# Tier, inherent risk, and deterministic residual scoring

Apply `company/policies/vendor-security-policy.md` by calling
`compute_risk_score`. Never compute a numeric score, risk band, or
`Next Reassessment` date by hand.

## 1. Decide tier and inherent inputs

- **Tier 1 (Subprocessor)**: processes or can access customer data,
  financial records, or source code; provides infrastructure, AI models, or
  inference to the product; or acts as a subprocessor under customer terms.
  Otherwise **Tier 2**. Data sensitivity is an input, not the answer: an API
  that receives invoice text is Tier 1 even if the form says Internal.
- **dataClassification**: `confidential` (customer data, financial records,
  source code, secrets), `internal` (internal docs, employee data, SSO
  tooling), or `public` (public/marketing only).
- **accessDepth**: `production-or-infrastructure`, `api-or-credentials`,
  `sso-saas`, or `none`.

## 2. Collect provenance-backed residual factors

Every factor passed to `compute_risk_score` requires a `provenance` string
citing the tool, document, or intake field ("per intake", "per kev_search
catalog 2026-09-14", "per lookup_auditor").

- **Threat signals**: `breachWithin3Years`, `activeRegulatoryEnforcement`,
  `kevMatch` (`none`, `match`, or `match-ransomware`), `epss` (`none`,
  `notable`, or `high`).
- **Assurance**:
  - `soc2`: `not-found`, `found-not-reviewed`, `summary-reviewed`, or
    `reviewed` (pass `periodEnd`, `unqualified`, and `provider` with the
    status from `lookup_auditor`).
  - `iso27001`: `not-found`, `found-not-verified`, or `verified-in-scope`
    (pass `expiresOn`, `accreditedIssuer`, and `provider` from
    `lookup_auditor`).
- **Privacy, AI, pentest, maturity**: record only what evidence supports;
  leave unverified controls `false` with provenance `"Not found"`.

## 3. Call `compute_risk_score` and use its output verbatim

Use the exact `inherent`, `residual`, `nextReassessment.date`, `findings`,
and `formatted.breakdownTable` returned by `compute_risk_score`:

```
Vendor Tier: Tier 1 - Subprocessor
Inherent Risk: HIGH (90/100)
Risk Rating (residual): HIGH (100/100)
Next Reassessment: YYYY-MM-DD
```

Then write three to five sentences of justification naming the top score
drivers and policy floors returned by the tool, citing the source for each
fact.
