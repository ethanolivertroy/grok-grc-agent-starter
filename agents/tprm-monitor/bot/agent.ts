import { homedir } from "node:os";
import { join } from "node:path";
import { defineAgent } from "@grok/agent-sdk";

/**
 * Third-Party Risk Monitor for the fictional Meridian Software.
 *
 * Where vendor-intake is a point-in-time assessment, this agent watches the
 * registry over time: reassessments coming due, new CISA KEV entries on
 * vendors already in use, and integrations a scan found that nobody
 * registered. Status changes are the only write and park on approval.
 */
export default defineAgent({
  name: "Third-Party Risk Monitor",
  description:
    "Weekly TPRM digest and on-demand checks: reassessments due, new KEV entries on registered vendors, and unregistered integrations from a scan.",
  model: {
    id: "grok-4.6",
    params: [
      { id: "effort", value: "high" },
      { id: "fast", value: "true" },
    ],
  },
  tools: [],
  local: {
    cwd: join(homedir(), ".cache", "grok-grc-agent-starter", "tprm-monitor"),
  },
  hosting: {
    egressDomains: ["raw.githubusercontent.com", "www.cisa.gov"],
  },
});
