---
description: Use before rate-vendor whenever a SOC 2 auditor, ISO 27001 certification body, or compliance platform is named in the intake or evidence. Look it up in the trusted auditor registry.
---

# Verify the auditor or certification body

Before giving assurance credit for a SOC 2 report or ISO 27001 certificate,
check who issued it with `lookup_auditor`. Never assign an auditor status
yourself.

1. **SOC 2 reports**: call `lookup_auditor` with `evidenceType: "soc2"` and
   the CPA firm name as printed on the report. Pass `location` (city and
   state) when the report prints one — shared firm names require location
   disambiguation.
2. **ISO 27001 certificates**: call `lookup_auditor` with
   `evidenceType: "iso27001"` and the certification body name.
3. **Compliance platforms**: if the report or trust center names a
   compliance platform, call `lookup_auditor` with `evidenceType: "other"`.
   If the platform is `not-reputable`, pass `status: "not-reputable"` and
   its concern to `compute_risk_score`.

## How each status affects `compute_risk_score`

- `trusted`: full credit (-10) and eligible to satisfy the lowering
  condition when the report is current and reviewed.
- `conditional`: full credit (-10) when the report itself is reviewed
  directly; carry the registry's concern into the assessment findings.
- `unknown`: half credit (-5), cannot satisfy the lowering condition on its
  own, and carries `verifyNextSteps` (AICPA Peer Review Public File, NASBA
  ALD, IAF CertSearch) into Recommended Next Steps.
- `not-reputable`: zero credit (+10 gap) and floors residual risk at HIGH.
