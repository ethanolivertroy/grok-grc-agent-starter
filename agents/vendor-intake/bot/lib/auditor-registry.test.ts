import assert from "node:assert/strict";
import { test } from "node:test";
import {
  auditorRegistrySchema,
  loadAuditorRegistry,
  lookupAuditor,
  normalizeAuditorName,
  splitAuditorName,
} from "./auditor-registry.js";

test("tracks a valid fictional auditor registry in company/vendors/auditors.json", () => {
  const registry = loadAuditorRegistry();
  assert.ok(registry.entries.length >= 6);
});

test("normalizeAuditorName strips legal suffixes conservatively and extracts parenthetical aliases", () => {
  assert.equal(normalizeAuditorName("Harborview Assurance, LLP"), "harborview assurance");
  assert.equal(normalizeAuditorName("The VerityCert Global Ltd."), "veritycert global");
  assert.equal(normalizeAuditorName("Miller & Associates PC"), "miller and associates");
  assert.deepEqual(splitAuditorName("Harborview Assurance (formerly Harborview & Reed)"), {
    name: "Harborview Assurance",
    aliases: ["Harborview & Reed"],
  });
});

test("trust is granted per evidence type: CPA firm trusted for soc2, unknown for iso27001 and other", () => {
  const registry = loadAuditorRegistry();
  const soc2 = lookupAuditor(registry, "Harborview Assurance, LLP", { evidenceType: "soc2" });
  assert.equal(soc2.matched, true);
  assert.equal(soc2.status, "trusted");
  assert.deepEqual(soc2.statusByEvidence, { soc2: "trusted", iso27001: "unknown" });

  const iso = lookupAuditor(registry, "Harborview Assurance LLP", { evidenceType: "iso27001" });
  assert.equal(iso.matched, true);
  assert.equal(iso.status, "unknown");
  assert.ok((iso.verifyNextSteps?.length ?? 0) > 0);

  const other = lookupAuditor(registry, "Harborview Assurance LLP", { evidenceType: "other" });
  assert.equal(other.status, "unknown");

  // Alias inside "(formerly ...)" still resolves cleanly.
  const alias = lookupAuditor(registry, "Harborview & Reed", { evidenceType: "soc2" });
  assert.equal(alias.matched, true);
  assert.equal(alias.status, "trusted");
});

test("ISO body is trusted for iso27001 and unknown for soc2", () => {
  const registry = loadAuditorRegistry();
  const iso = lookupAuditor(registry, "VerityCert", { evidenceType: "iso27001" });
  assert.equal(iso.matched, true);
  assert.equal(iso.status, "trusted");

  const soc2 = lookupAuditor(registry, "VerityCert", { evidenceType: "soc2" });
  assert.equal(soc2.matched, true);
  assert.equal(soc2.status, "unknown");
});

test("not-reputable and conditional statuses apply across every evidence type", () => {
  const registry = loadAuditorRegistry();
  for (const evidenceType of ["soc2", "iso27001", "other"] as const) {
    const bad = lookupAuditor(registry, "QuickStamp", { evidenceType });
    assert.equal(bad.matched, true);
    assert.equal(bad.status, "not-reputable");

    const cond = lookupAuditor(registry, "Ridgeway CPA Group PC", { evidenceType });
    assert.equal(cond.matched, true);
    assert.equal(cond.status, "conditional");
  }
});

test("shared names require location to disambiguate and never guess", () => {
  const registry = loadAuditorRegistry();
  const noLoc = lookupAuditor(registry, "Miller & Associates", { evidenceType: "soc2" });
  assert.equal(noLoc.matched, false);
  assert.equal(noLoc.status, "unknown");
  assert.equal(noLoc.candidates?.length, 2);

  const boston = lookupAuditor(registry, "Miller & Associates", {
    evidenceType: "soc2",
    location: "Boston, MA",
  });
  assert.equal(boston.matched, true);
  assert.equal(boston.entry?.id, "miller-associates-boston");
  assert.equal(boston.status, "trusted");

  const austin = lookupAuditor(registry, "Miller & Associates", {
    evidenceType: "soc2",
    location: "Austin, TX",
  });
  assert.equal(austin.matched, true);
  assert.equal(austin.entry?.id, "miller-associates-austin");
  assert.equal(austin.status, "unknown");
});

test("unknown firms return verifyNextSteps and schema rejects invalid trusted/not-reputable entries", () => {
  const registry = loadAuditorRegistry();
  const missing = lookupAuditor(registry, "Unlisted Audit Firm LLC", { evidenceType: "soc2" });
  assert.equal(missing.matched, false);
  assert.equal(missing.status, "unknown");
  assert.ok((missing.verifyNextSteps?.length ?? 0) >= 3);

  assert.throws(() =>
    auditorRegistrySchema.parse({
      version: 1,
      updatedAt: "2026-09-14",
      entries: [
        {
          id: "bad-entry",
          name: "Bad Entry",
          aliases: [],
          kind: ["cpa-firm"],
          status: "not-reputable",
          programs: [],
          accreditation: {},
          evidence: [],
          sources: [],
          concerns: [],
          reviewedBy: "grc",
          reviewedOn: "2026-08-01",
          nextReview: "2027-08-01",
        },
      ],
    })
  );
});
