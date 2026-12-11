import assert from "node:assert/strict";
import { test } from "node:test";
import { addMonths, findVendor, recentlyAssessed, slugify, type VendorRow } from "./registry.js";

const row = (slug: string, name: string, assessedOn: string): VendorRow => ({
  slug,
  name,
  website: "",
  category: "",
  dataAccess: "",
  tier: "Tier 2",
  inherentRisk: "MEDIUM",
  residualRisk: "MEDIUM",
  status: "Approved",
  assessedOn,
  nextReassessment: null,
  evidence: [],
  businessOwner: "",
  notes: "",
});

const rows = [
  row("pinebridge-analytics", "Pinebridge Analytics", "2025-10-15"),
  row("quillnote", "Quillnote", "2026-09-02"),
];

test("slugify", () => {
  assert.equal(slugify("Brightpath Payments, Inc."), "brightpath-payments-inc");
});

test("findVendor prefers exact matches, then distinctive tokens", () => {
  assert.deepEqual(findVendor("quillnote", rows).map((r) => r.slug), ["quillnote"]);
  assert.deepEqual(findVendor("Pinebridge", rows).map((r) => r.slug), ["pinebridge-analytics"]);
  assert.deepEqual(findVendor("Totally New Vendor", rows), []);
});

test("recentlyAssessed uses the window", () => {
  const now = new Date("2026-09-21T00:00:00Z");
  assert.equal(recentlyAssessed(rows[1]!, 30, now), true);
  assert.equal(recentlyAssessed(rows[0]!, 30, now), false);
});

test("addMonths", () => {
  assert.equal(addMonths("2026-09-21", 12), "2027-09-21");
  assert.equal(addMonths("2026-01-31", 1), "2026-03-03");
});
