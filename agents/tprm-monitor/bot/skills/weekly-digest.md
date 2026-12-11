---
description: Use for "run the digest", "weekly TPRM", or "what needs attention". Three tool calls, three sections, one line of next actions.
---

# Weekly TPRM digest

1. `reassessments_due` with `withinDays: 30`.
2. `kev_watch` with `sinceDays: 30`.
3. `reconcile_integrations`.

Write three sections in this order, each two to six lines:

**Reassessments.** Overdue first with days overdue, then due within 30
days with the date. Name the vendor, tier, and residual rating from the
tool output. "None overdue, none due" is fine.

**Exploited vulnerabilities.** For each registry vendor with a new KEV
match: vendor, CVE ids, product, date added, ransomware flag if Known.
Confirm the `vendorProject` is that vendor; if it is a shared word, say
"possible match, needs a human" instead of raising it. Cite the catalog
version. "No new KEV entries match a registered vendor as of catalog X" is
the expected line most weeks.

**Unregistered integrations.** Each detected vendor with no registry row,
with its signals, and the statement that it needs an intake. Then retired
vendors still detected (a finding) and active vendors not seen by the scan
(a question, not a finding: the scan may not cover that system).

Close with one line, `Next:`, listing the concrete actions in priority
order: intake for unregistered, reassessment for overdue, human review for
KEV matches.

Do not pad. Do not restate the registry. Do not change any status from the
digest; that is a separate, human-initiated step.
