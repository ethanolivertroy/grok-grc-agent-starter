import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { changedFiles, COMPANY_FIXTURES, DemoServer, DIRECT_SURFACES, snapshotFiles } from "./demo-server.js";
import { ScriptedRunner, type ToolArgs, type ToolOutput } from "./scripted-runner.js";

/** `ctx.approvedBy` when the loopback playground approves: the default `localDevStrict()` principal. */
const APPROVER = "local (local-dev-strict)";
const NO_APPROVER = /This call has no approver, so nothing was written\./;

type WriteTool = {
  slug: string;
  tool: string;
  /** Output key that says whether the write happened. */
  flag: string;
  input: ToolArgs;
  /** Files under company/ that the approved write adds or changes. */
  writes(output: ToolOutput): string[];
  /** Checks the written record and returns the approver it names. */
  recordedApprover(company: string, output: ToolOutput): string;
};

const WRITE_TOOLS: WriteTool[] = [
  {
    slug: "vendor-intake",
    tool: "record_assessment",
    flag: "recorded",
    input: {
      vendor: "Approval Test Vendor",
      dataAccess: "Invoice text sent to the vendor's search API",
      tier: "Tier 1",
      inherentRisk: "HIGH",
      residualRisk: "MEDIUM",
      nextReassessment: "2027-10-01",
      summary: "Tier 1 subprocessor handling confidential data; no KEV entries found.",
      assessmentMarkdown: "# Approval Test Vendor - Vendor Security Assessment\n\nBody of the assessment for the test.",
    },
    writes: () => ["vendors/assessments/approval-test-vendor.md", "vendors/registry.local.json"],
    recordedApprover(company) {
      const [row] = readJson(company, "vendors/registry.local.json").vendors;
      assert.deepEqual([row.slug, row.status], ["approval-test-vendor", "Assessed, pending approval"]);
      return row.recordedBy;
    },
  },
  {
    slug: "tprm-monitor",
    tool: "update_vendor_status",
    flag: "updated",
    input: { slug: "quillnote", status: "Reassessment due", note: "New KEV match; reassess" },
    writes: () => ["vendors/registry.local.json"],
    recordedApprover(company) {
      const patch = readJson(company, "vendors/registry.local.json").patches.quillnote;
      assert.equal(patch.status, "Reassessment due");
      assert.match(patch.notes, /\[\d{4}-\d{2}-\d{2} local \(local-dev-strict\)\] New KEV match; reassess$/);
      return patch.updatedBy;
    },
  },
];

const runner = new ScriptedRunner();
const trackedFixtures = snapshotFiles(COMPANY_FIXTURES);
let demo: DemoServer;
let company = "";

before(async () => {
  demo = await DemoServer.start(runner);
});

after(async () => {
  await demo?.close();
});

beforeEach(() => {
  runner.reset();
  company = demo.freshCompany();
});

for (const write of WRITE_TOOLS) {
  describe(`${write.tool} (${write.slug})`, () => {
    test("a scripted model turn calls it and the call parks for approval", async () => {
      const baseline = snapshotFiles(company);
      const call = runner.queueCall(write.tool, write.input);
      const sessionId = await demo.startSession(write.slug, `Call ${write.tool}.`);
      const pending = await demo.waitForApproval(write.slug, sessionId);
      assert.equal(pending.callId, call.callId);
      assert.equal(pending.toolName, write.tool);
      assert.deepEqual(pick(pending.args, Object.keys(write.input)), write.input);
      assert.equal(await demo.isRunning(write.slug, sessionId), true);
      assert.deepEqual(changedFiles(baseline, snapshotFiles(company)), []);
      await demo.resolveApproval(write.slug, sessionId, pending.callId, "deny");
      await call.result;
    });

    test("Approve through the approvals route runs the write and records the approver", async () => {
      const baseline = snapshotFiles(company);
      const call = runner.queueCall(write.tool, write.input);
      const sessionId = await demo.startSession(write.slug, `Call ${write.tool}.`);
      const pending = await demo.waitForApproval(write.slug, sessionId);
      await demo.resolveApproval(write.slug, sessionId, pending.callId, "approve");
      const output = await call.result;
      assert.equal(output[write.flag], true, JSON.stringify(output));
      assert.deepEqual(changedFiles(baseline, snapshotFiles(company)), write.writes(output).sort());
      assert.equal(write.recordedApprover(company, output), APPROVER);
    });

    test("Deny through the approvals route writes nothing", async () => {
      const baseline = snapshotFiles(company);
      const call = runner.queueCall(write.tool, write.input);
      const sessionId = await demo.startSession(write.slug, `Call ${write.tool}.`);
      const pending = await demo.waitForApproval(write.slug, sessionId);
      await demo.resolveApproval(write.slug, sessionId, pending.callId, "deny");
      assert.deepEqual(await call.result, {
        content: [{ type: "text", text: `Tool "${write.tool}" was denied by a human approver.` }],
        isError: true,
      });
      assert.deepEqual(changedFiles(baseline, snapshotFiles(company)), []);
    });

    test("agent-sdk tool call, handle.callTool, POST /v1/tools, and MCP call_tool refuse and write nothing", async () => {
      const baseline = snapshotFiles(company);
      const sessionId = await demo.startSession(write.slug, "Hello.");
      await demo.waitUntilIdle(write.slug, sessionId);
      const calls = [undefined, sessionId].flatMap((boundTo) =>
        DIRECT_SURFACES.map(async (surface) => ({
          where: boundTo === undefined ? surface : `${surface} bound to a session`,
          output: await demo.callDirect(surface, write.slug, write.tool, write.input, boundTo),
        }))
      );
      for (const { where, output } of await Promise.all(calls)) {
        assert.equal(output?.[write.flag], false, `${where}: ${JSON.stringify(output)}`);
        assert.match(output.error, NO_APPROVER, where);
      }
      assert.deepEqual(changedFiles(baseline, snapshotFiles(company)), []);
    });
  });
}

test("leaves the tracked company/ fixtures untouched", () => {
  assert.deepEqual(changedFiles(trackedFixtures, snapshotFiles(COMPANY_FIXTURES)), []);
});

function readJson(company: string, path: string): any {
  return JSON.parse(readFileSync(join(company, path), "utf8"));
}

function pick(record: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((key) => [key, record[key]]));
}
