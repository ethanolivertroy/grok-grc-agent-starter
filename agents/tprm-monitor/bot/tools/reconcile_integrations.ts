import { defineTool } from "@grok/agent-sdk/tools";
import { z } from "zod";
import { loadScan, reconcile } from "../lib/reconcile.js";
import { loadRegistry } from "../lib/registry.js";

export default defineTool({
  description:
    "Join the latest integration scan (package manifests, environment variable prefixes, infrastructure providers) against the vendor registry. Returns unregistered integrations, registry vendors not seen by the scan, retired vendors still detected, and matches.",
  effect: "read",
  inputSchema: z.object({}),
  async execute() {
    const scan = loadScan();
    const result = reconcile(loadRegistry(), scan);
    return {
      ...result,
      method: scan.method,
      unregisteredCount: result.unregistered.length,
      notDetectedCount: result.notDetected.length,
    };
  },
});
