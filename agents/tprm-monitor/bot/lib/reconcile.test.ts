import assert from "node:assert/strict";
import { test } from "node:test";
import { reassessmentsDue, reconcile } from "./reconcile.js";
import type { VendorRow } from "./registry.js";

const row = (slug: string, name: string, status: string, next: string | null): VendorRow => ({
  slug,
  name,
  website: "",
  category: "",
  dataAccess: "",
  tier: "Tier 1",
  inherentRisk: "HIGH",
  residualRisk: "MEDIUM",
  status,
  assessedOn: "2025-01-01",
  nextReassessment: next,
  evidence: [],
  businessOwner: "",
  notes: "",
});

const rows = [
  row("lanternmail", "Lanternmail", "Approved", "2026-08-30"),
  row("pinebridge-analytics", "Pinebridge Analytics", "Approved", "2026-10-15"),
  row("cloudstack-hosting", "Cloudstack Hosting", "Approved", "2027-03-01"),
  row("northgate-backup", "Northgate Backup", "Retired", null),
];

test("reconcile buckets detected integrations", () => {
  const result = reconcile(rows, {
    scannedAt: "2026-09-19T05:00:00Z",
    method: "test",
    integrations: [
      { vendor: "Lanternmail", signals: ["lanternmail-node"] },
      { vendor: "Fathomsearch", signals: ["FATHOM_API_KEY"] },
      { vendor: "Northgate Backup", signals: ["NORTHGATE_KEY"] },
    ],
  });
  assert.deepEqual(result.matched.map((m) => m.slug), ["lanternmail"]);
  assert.deepEqual(result.unregistered.map((u) => u.vendor), ["Fathomsearch"]);
  assert.deepEqual(result.retiredStillDetected.map((r) => r.slug), ["northgate-backup"]);
  assert.deepEqual(result.notDetected.map((n) => n.slug), ["pinebridge-analytics", "cloudstack-hosting"]);
});

test("reassessmentsDue splits overdue and due soon, skips retired", () => {
  const report = reassessmentsDue(rows, 30, new Date("2026-09-21T12:00:00Z"));
  assert.deepEqual(report.overdue.map((r) => r.slug), ["lanternmail"]);
  assert.equal(report.overdue[0]?.daysOverdue, 22);
  assert.deepEqual(report.dueSoon.map((r) => r.slug), ["pinebridge-analytics"]);
  assert.equal(report.dueSoon[0]?.daysUntilDue, 24);
});
