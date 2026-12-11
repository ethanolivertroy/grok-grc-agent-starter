import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import type { AuthContext } from "@grok/agent-sdk";
import type { ToolContext } from "@grok/agent-sdk/tools";
import type { ZodTypeAny } from "zod";
import { companyDir } from "../lib/company.js";
import tool from "./record_assessment.js";

const LOCAL: AuthContext = { authenticator: "local-dev-strict", principalId: "local", principalType: "user" };
const SLACK: AuthContext = {
  authenticator: "slack",
  principalId: "slack:TEXAMPLE:CEXAMPLE:1700000000.000100",
  principalType: "user",
  attributes: { team_id: "TEXAMPLE", channel_id: "CEXAMPLE", thread_ts: "1700000000.000100", user_id: "UAPPROVER" },
};
const INPUT = {
  vendor: "Approval Test Vendor",
  dataAccess: "Invoice text sent to the vendor's search API",
  tier: "Tier 1",
  inherentRisk: "HIGH",
  residualRisk: "MEDIUM",
  nextReassessment: "2027-10-01",
  summary: "Tier 1 subprocessor handling confidential data; no KEV entries found.",
  assessmentMarkdown: "# Approval Test Vendor - Vendor Security Assessment\n\nBody of the assessment for the test.",
};

let dir = "";
let previous: string | undefined;

beforeEach(() => {
  previous = process.env.GRC_DEMO_COMPANY_DIR;
  delete process.env.GRC_DEMO_COMPANY_DIR;
  dir = mkdtempSync(join(tmpdir(), "grc-assessment-"));
  cpSync(companyDir(), dir, { recursive: true, filter: (src) => !/\.local\.jsonl?$/.test(src) });
  process.env.GRC_DEMO_COMPANY_DIR = dir;
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  if (previous === undefined) {
    delete process.env.GRC_DEMO_COMPANY_DIR;
  } else {
    process.env.GRC_DEMO_COMPANY_DIR = previous;
  }
});

function parse(input: object): unknown {
  return (tool.inputSchema as ZodTypeAny).parse(input);
}

function call(purpose: "live" | "eval", approvedBy?: AuthContext, input: object = INPUT): Promise<Record<string, any>> {
  const ctx: Partial<ToolContext> = {
    session: { id: "ses_test", channelId: "http", mode: "chat", purpose, auth: LOCAL },
    approvedBy,
  };
  const execute = tool.execute as unknown as (input: unknown, ctx: ToolContext) => Promise<Record<string, any>>;
  return execute(parse(input), ctx as ToolContext);
}

const overlay = () => join(dir, "vendors", "registry.local.json");
const assessments = () => readdirSync(join(dir, "vendors", "assessments")).sort();
const rows = () => JSON.parse(readFileSync(overlay(), "utf8")).vendors;

test("records the playground approver as recordedBy on the registry row", async () => {
  const result = await call("live", LOCAL);
  assert.equal(result.recorded, true);
  assert.equal(existsSync(result.file), true);
  const [row] = rows();
  assert.equal(row.slug, "approval-test-vendor");
  assert.equal(row.status, "Assessed, pending approval");
  assert.equal(row.recordedBy, "local (local-dev-strict)");
});

test("a Slack approval records the user who clicked, not the thread", async () => {
  const result = await call("live", SLACK);
  assert.equal(result.recorded, true);
  assert.equal(rows()[0].recordedBy, "UAPPROVER (slack)");
});

test("refuses to write when no one approved the call", async () => {
  const before = assessments();
  const result = await call("live");
  assert.equal(result.recorded, false);
  assert.match(result.error, /no approver/);
  assert.deepEqual(assessments(), before);
  assert.equal(existsSync(overlay()), false);
});

test("eval sessions return the stub and write nothing, approved or not", async () => {
  const before = assessments();
  for (const approvedBy of [LOCAL, undefined]) {
    const result = await call("eval", approvedBy);
    assert.deepEqual(Object.keys(result).sort(), ["dryRun", "recorded", "row"]);
    assert.equal(result.recorded, false);
    assert.equal(result.dryRun, true);
    assert.equal(result.row.slug, "approval-test-vendor");
    assert.equal(result.row.recordedBy, undefined);
  }
  assert.deepEqual(assessments(), before);
  assert.equal(existsSync(overlay()), false);
});

test("dry-run sessions get dryRunResult because the tool is a write", () => {
  assert.equal(tool.effect, "write");
  assert.equal(tool.needsApproval, true);
  const dryRunResult = tool.dryRunResult as (input: unknown) => unknown;
  assert.deepEqual(dryRunResult(parse(INPUT)), { recorded: false, dryRun: true, slug: "approval-test-vendor" });
});

test("refuses a vendor name with no Latin letters or digits instead of filing it under an empty slug", async () => {
  const before = assessments();
  for (const vendor of ["Ромашка", "株式会社テスト"]) {
    const result = await call("live", LOCAL, { ...INPUT, vendor });
    assert.equal(result.recorded, false, vendor);
    assert.match(result.error, /no Latin letters or digits/);
  }
  assert.deepEqual(assessments(), before);
  assert.equal(existsSync(overlay()), false);
});

test("refuses a file name that matches a tracked file in another case", async () => {
  const readme = join(dir, "vendors", "assessments", "README.md");
  const tracked = readFileSync(readme, "utf8");
  const result = await call("live", LOCAL, { ...INPUT, vendor: "ReadMe" });
  assert.equal(result.recorded, false);
  assert.match(result.error, /readme\.md would overwrite README\.md/);
  assert.equal(readFileSync(readme, "utf8"), tracked);
  assert.deepEqual(assessments(), ["README.md"]);
  assert.equal(existsSync(overlay()), false);
});

test("refuses to record inherent HIGH as residual LOW, even when approved", async () => {
  const before = assessments();
  const result = await call("live", LOCAL, { ...INPUT, residualRisk: "LOW" });
  assert.equal(result.recorded, false);
  assert.match(result.error, /inherent HIGH can end at MEDIUM residual, never LOW/);
  assert.deepEqual(assessments(), before);
  assert.equal(existsSync(overlay()), false);
});

test("records deterministic numeric scores when provided and rejects score/band mismatches", async () => {
  const bad = await call("live", LOCAL, { ...INPUT, inherentScore: 90, residualScore: 20 });
  assert.equal(bad.recorded, false);
  assert.match(bad.error, /residualScore \(20\) does not match residualRisk \(MEDIUM\)/);

  const ok = await call("live", LOCAL, {
    ...INPUT,
    inherentScore: 90,
    residualScore: 55,
    scoreVersion: "meridian-vsp-1.0",
  });
  assert.equal(ok.recorded, true);
  const [row] = rows();
  assert.equal(row.inherentScore, 90);
  assert.equal(row.residualScore, 55);
  assert.equal(row.scoreVersion, "meridian-vsp-1.0");
});
