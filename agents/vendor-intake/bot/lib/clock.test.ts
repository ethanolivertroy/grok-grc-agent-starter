import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fixtureNow, fixtureToday } from "./company.js";
import { daysSince, findVendor, loadRegistry, recentlyAssessed, today } from "./registry.js";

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
    assert.equal(recentlyAssessed(quill, 30, new Date("2026-10-03T00:00:00Z")), false);
    assert.equal(today(), new Date().toISOString().slice(0, 10));

    const pinned = mkdtempSync(join(tmpdir(), "grc-asof-"));
    dirs.push(pinned);
    writeFileSync(join(pinned, "profile.json"), JSON.stringify({ asOf: "2024-06-01" }));
    process.env.GRC_DEMO_COMPANY_DIR = pinned;
    assert.equal(fixtureToday(), "2024-06-01");
    assert.equal(daysSince("2024-05-20"), 12);
    assert.equal(today(), new Date().toISOString().slice(0, 10));
    assert.notEqual(today(), fixtureToday());

    const open = mkdtempSync(join(tmpdir(), "grc-no-asof-"));
    dirs.push(open);
    writeFileSync(join(open, "profile.json"), "{}\n");
    process.env.GRC_DEMO_COMPANY_DIR = open;
    const before = Date.now();
    const now = fixtureNow();
    const after = Date.now();
    assert.ok(now.getTime() >= before && now.getTime() <= after);
    assert.equal(fixtureToday(), now.toISOString().slice(0, 10));
    assert.equal(daysSince("2020-01-01"), daysSince("2020-01-01", now));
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
