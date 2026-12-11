import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fixtureNow, fixtureToday } from "./company.js";
import { reassessmentsDue } from "./reconcile.js";
import { daysSince, findVendor, loadRegistry, recentlyAssessed, today, type VendorRow } from "./registry.js";

function row(slug: string, next: string | null, status = "Approved"): VendorRow {
  return {
    slug,
    name: slug,
    website: "",
    category: "",
    dataAccess: "",
    tier: "Tier 1",
    inherentRisk: "HIGH",
    residualRisk: "MEDIUM",
    status,
    assessedOn: "2026-09-02",
    nextReassessment: next,
    evidence: [],
    businessOwner: "",
    notes: "",
  };
}

test("fixture comparisons use profile.asOf, and omit it to keep the wall clock", () => {
  const previous = process.env.GRC_DEMO_COMPANY_DIR;
  delete process.env.GRC_DEMO_COMPANY_DIR;
  const dirs: string[] = [];
  try {
    assert.equal(fixtureToday(), "2026-09-21");
    assert.equal(daysSince("2026-09-02"), 19);
    const quill = findVendor("Quillnote", loadRegistry())[0];
    assert.ok(quill);
    assert.equal(recentlyAssessed(quill), true);
    const due = reassessmentsDue(loadRegistry(), 30);
    assert.equal(due.today, "2026-09-21");
    assert.ok(due.overdue.some((vendor) => vendor.slug === "lanternmail"));
    assert.ok(due.dueSoon.some((vendor) => vendor.slug === "pinebridge-analytics"));
    assert.equal(today(), new Date().toISOString().slice(0, 10));

    const pinned = mkdtempSync(join(tmpdir(), "grc-asof-"));
    dirs.push(pinned);
    writeFileSync(join(pinned, "profile.json"), JSON.stringify({ asOf: "2024-06-01" }));
    process.env.GRC_DEMO_COMPANY_DIR = pinned;
    assert.equal(fixtureToday(), "2024-06-01");
    const pinnedDue = reassessmentsDue(
      [row("late", "2024-05-01"), row("soon", "2024-06-20"), row("later", "2024-08-01")],
      30
    );
    assert.equal(pinnedDue.today, "2024-06-01");
    assert.deepEqual(pinnedDue.overdue.map((vendor) => vendor.slug), ["late"]);
    assert.deepEqual(pinnedDue.dueSoon.map((vendor) => vendor.slug), ["soon"]);
    assert.notEqual(today(), fixtureToday());

    const open = mkdtempSync(join(tmpdir(), "grc-no-asof-"));
    dirs.push(open);
    writeFileSync(join(open, "profile.json"), "{}\n");
    process.env.GRC_DEMO_COMPANY_DIR = open;
    const before = Date.now();
    const now = fixtureNow();
    const after = Date.now();
    assert.ok(now.getTime() >= before && now.getTime() <= after);
    const wall = now.toISOString().slice(0, 10);
    assert.equal(fixtureToday(), wall);
    const shift = (days: number) => {
      const date = new Date(`${wall}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + days);
      return date.toISOString().slice(0, 10);
    };
    const openDue = reassessmentsDue(
      [
        row("late", shift(-1)),
        row("soon", shift(10)),
        row("later", shift(40)),
        row("gone", null, "Retired"),
      ],
      30
    );
    assert.equal(openDue.today, wall);
    assert.deepEqual(openDue.overdue.map((vendor) => vendor.slug), ["late"]);
    assert.deepEqual(openDue.dueSoon.map((vendor) => vendor.slug), ["soon"]);
  } finally {
    for (const dir of dirs) {
      rmSync(dir, { recursive: true, force: true });
    }
    if (previous === undefined) {
      delete process.env.GRC_DEMO_COMPANY_DIR;
    } else {
      process.env.GRC_DEMO_COMPANY_DIR = previous;
    }
  }
});
