import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { type AgentServeHandle, serve, type ServeOptions } from "@grok/agent-sdk";
import type { ScriptedRunner, ToolArgs, ToolOutput } from "./scripted-runner.js";

const execFileAsync = promisify(execFile);

const REPO = fileURLToPath(new URL("..", import.meta.url));
export const COMPANY_FIXTURES = join(REPO, "company");

const sdkManifest = createRequire(import.meta.url).resolve("@grok/agent-sdk/package.json");
const AGENT_SDK_CLI = join(
  dirname(sdkManifest),
  (JSON.parse(readFileSync(sdkManifest, "utf8")) as { bin: { "agent-sdk": string } }).bin["agent-sdk"]
);

/** Gitignored files that approved writes add under company/. A fresh copy starts without them. */
const WRITE_OUTPUTS = [/\.local\.jsonl?$/, /^(vendors\/assessments|kb\/proposals)\/(?!README\.md$)[^/]+\.md$/];

/** Variables that would let a served agent reach past this run: Cursor and Slack credentials, OTLP export. */
const OUTSIDE_ACCESS =
  /^(CURSOR_API_KEY|CURSOR_SERVICE_ACCOUNT_KEY|AGENT_SERVE_CONFIG_DIR|XDG_CONFIG_HOME)$|SLACK_(BOT|APP)_TOKEN$|^OTEL_EXPORTER_OTLP_/;

export const DIRECT_SURFACES = ["agent-sdk tool call", "handle.callTool", "POST /v1/tools", "MCP call_tool"] as const;
export type DirectSurface = (typeof DIRECT_SURFACES)[number];

export type PendingApproval = { callId: string; toolName: string; args: Record<string, unknown> };

/** Relative path to sha256 for every file under `dir`. */
export function snapshotFiles(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const path = join(entry.parentPath, entry.name);
      files[toPosix(relative(dir, path))] = createHash("sha256").update(readFileSync(path)).digest("hex");
    }
  }
  return files;
}

export function changedFiles(before: Record<string, string>, after: Record<string, string>): string[] {
  const paths = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...paths].filter((path) => before[path] !== after[path]).sort();
}

/**
 * Both TPRM agents served from agents/ the way `npm run dev` serves them,
 * with a scripted runner in place of the Cursor SDK. HOME (which holds each
 * agent's `local.cwd` and any stored `agent-sdk login`), server state, and the
 * company folder are temp directories, and OUTSIDE_ACCESS variables are unset.
 */
export class DemoServer {
  private constructor(
    private readonly handle: AgentServeHandle,
    private readonly root: string,
    private readonly restoreEnv: () => void
  ) {}

  static async start(runner: ScriptedRunner): Promise<DemoServer> {
    const root = mkdtempSync(join(tmpdir(), "grc-approval-gate-"));
    const restoreEnv = isolateEnvironment(root);
    copyCompany(root);
    const options: ServeOptions & { runner: ScriptedRunner } = {
      port: 0,
      dev: true,
      // The playground's Approve and Deny buttons post to the approvals route these tests call.
      playground: false,
      docs: false,
      stateRoot: join(root, "state"),
      logger: () => {},
      runner,
    };
    try {
      return new DemoServer(await serve(join(REPO, "agents"), options), root, restoreEnv);
    } catch (error) {
      restoreEnv();
      rmSync(root, { recursive: true, force: true });
      throw error;
    }
  }

  async close(): Promise<void> {
    await this.handle.close();
    this.restoreEnv();
    rmSync(this.root, { recursive: true, force: true });
  }

  /** Points GRC_DEMO_COMPANY_DIR at a new copy of company/ and returns it. */
  freshCompany(): string {
    return copyCompany(this.root);
  }

  /** `workspaceFiles` maps workspace-relative paths to contents written before the first turn. */
  async startSession(slug: string, message: string, workspaceFiles?: Record<string, string>): Promise<string> {
    return (await this.api(slug, "/v1/session", { message, workspaceFiles })).sessionId;
  }

  async waitForApproval(slug: string, sessionId: string): Promise<PendingApproval> {
    const pending: PendingApproval[] = await poll(`a parked call in ${sessionId}`, async () => {
      const listed = (await this.api(slug, `/v1/session/${sessionId}/approvals`)).pending;
      return listed.length > 0 ? listed : undefined;
    });
    assert.equal(pending.length, 1, JSON.stringify(pending));
    return pending[0]!;
  }

  async resolveApproval(slug: string, sessionId: string, callId: string, decision: "approve" | "deny"): Promise<void> {
    const resolved = await this.api(slug, `/v1/session/${sessionId}/approvals/${callId}`, { decision });
    assert.equal(resolved.decision, decision);
  }

  async isRunning(slug: string, sessionId: string): Promise<boolean> {
    const { sessions } = await this.api(slug, "/v1/sessions");
    return sessions.find((session: { sessionId: string }) => session.sessionId === sessionId).running;
  }

  async waitUntilIdle(slug: string, sessionId: string): Promise<void> {
    await poll(`${sessionId} to finish its turn`, async () => ((await this.isRunning(slug, sessionId)) ? undefined : true));
  }

  /** Runs `tool` with no model turn, so nothing parks for approval. Returns what the tool returned. */
  async callDirect(
    surface: DirectSurface,
    slug: string,
    tool: string,
    input: ToolArgs,
    sessionId?: string
  ): Promise<ToolOutput> {
    switch (surface) {
      case "agent-sdk tool call":
        return this.agentSdkCall(slug, tool, input, sessionId);
      case "handle.callTool":
        return (await this.handle.callTool(tool, input, { slug, sessionId })).result as ToolOutput;
      case "POST /v1/tools":
        return (await this.api(slug, `/v1/tools/${tool}`, { input, sessionId })).result;
      case "MCP call_tool":
        return this.mcpCallTool(slug, tool, input, sessionId);
      default: {
        const unhandled: never = surface;
        throw new Error(`Unknown direct-call surface ${String(unhandled)}`);
      }
    }
  }

  private async agentSdkCall(slug: string, tool: string, input: ToolArgs, sessionId?: string): Promise<ToolOutput> {
    const args = [AGENT_SDK_CLI, "tool", "call", tool, "--url", `${this.handle.url}/${slug}`, "--input", JSON.stringify(input), "--json"];
    if (sessionId !== undefined) {
      args.push("--session", sessionId);
    }
    // With --json, `agent-sdk tool call` prints the server's full response either way and exits 1 when it is not ok.
    const { stdout } = await execFileAsync(process.execPath, args, {
      cwd: this.root,
      env: { ...process.env, AGENT_SERVE_NO_UPDATE_CHECK: "1" },
    }).catch((error: { stdout?: string }) => ({ stdout: error.stdout ?? "" }));
    return JSON.parse(stdout).result;
  }

  private async mcpCallTool(slug: string, tool: string, input: ToolArgs, sessionId?: string): Promise<ToolOutput> {
    const response = await fetch(`${this.handle.url}/${slug}/v1/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "call_tool", arguments: { toolName: tool, input, sessionId } },
      }),
    });
    const reply = await response.json();
    assert.equal(response.status, 200, JSON.stringify(reply));
    return JSON.parse(reply.result.content[0].text).result;
  }

  private async api(slug: string, path: string, body?: object): Promise<any> {
    const response = await fetch(
      `${this.handle.url}/${slug}${path}`,
      body === undefined
        ? undefined
        : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }
    );
    const payload = await response.json();
    assert.equal(response.status, 200, `${path}: ${JSON.stringify(payload)}`);
    return payload;
  }
}

function isolateEnvironment(root: string): () => void {
  const saved = { ...process.env };
  for (const name of Object.keys(process.env)) {
    if (OUTSIDE_ACCESS.test(name)) {
      delete process.env[name];
    }
  }
  const home = join(root, "home");
  mkdirSync(home);
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  // Unset, Agent SDK reads the key from a fixed hosted path instead.
  process.env.CURSOR_API_KEY_FILE = join(root, "no-cursor-api-key");
  return () => {
    for (const name of Object.keys(process.env)) {
      if (!(name in saved)) {
        delete process.env[name];
      }
    }
    Object.assign(process.env, saved);
  };
}

function copyCompany(root: string): string {
  const dir = mkdtempSync(join(root, "company-"));
  cpSync(COMPANY_FIXTURES, dir, {
    recursive: true,
    filter: (src) => !WRITE_OUTPUTS.some((output) => output.test(toPosix(relative(COMPANY_FIXTURES, src)))),
  });
  process.env.GRC_DEMO_COMPANY_DIR = dir;
  return dir;
}

function toPosix(path: string): string {
  return path.split(sep).join("/");
}

async function poll<T>(what: string, probe: () => Promise<T | undefined>): Promise<T> {
  const deadline = Date.now() + 5_000;
  for (;;) {
    const value = await probe();
    if (value !== undefined) {
      return value;
    }
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${what}`);
    }
    await delay(10);
  }
}
