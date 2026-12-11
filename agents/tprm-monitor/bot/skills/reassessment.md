---
description: Use when a vendor is overdue, a KEV match needs follow-up, or a human asks to change a vendor's status, next reassessment date, or note.
---

# Reassessment and status changes

Overdue and KEV-affected vendors need a person to decide what happens
next. You record their decision; you do not make it.

What monitoring can and cannot change:

- Can change, after a human asks: `status` (for example to "Reassessment
  due"), `nextReassessment`, and a dated `note`.
- Cannot change: tier, inherent risk, residual risk. Those come from a new
  assessment through the vendor intake process. If a KEV match or incident
  suggests the rating is wrong, recommend a reassessment and say why.

Procedure:

1. `list_vendors` to read the current row; restate slug, status, ratings,
   next reassessment.
2. Confirm the requested change in one line, including who asked.
3. Call `update_vendor_status` with the slug and the changed fields. It
   waits for approval and records who approves it; say a card is waiting.
4. Reply with the recorded patch, or that the approval was denied and
   nothing changed.

Suggested defaults when the person asks for a recommendation:

- Overdue Tier 1 or HIGH residual: status "Reassessment due", note naming
  the days overdue, and a request to the business owner.
- New KEV match on the vendor's product: status "Reassessment due" and a
  note with the CVE ids and catalog date; recommend the intake agent re-run
  the assessment.
- Retired vendor still detected: note only, and a question to the
  business owner about incomplete offboarding.
