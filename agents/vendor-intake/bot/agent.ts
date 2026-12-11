import { homedir } from "node:os";
import { join } from "node:path";
import { defineAgent } from "@grok/agent-sdk";

/**
 * Vendor Intake Agent for the fictional Meridian Software.
 *
 * One intake message in, one assessment out. Research comes from server
 * tools: the vendor and auditor registries in company/, CISA KEV and FIRST
 * EPSS (public, unauthenticated), and RDAP. A deterministic 0-100 scoring
 * engine (`compute_risk_score`) encodes the vendor security policy in code.
 * The only write parks on approval.
 */
export default defineAgent({
  name: "Vendor Intake Agent",
  description:
    "Assesses a new vendor request: dedups against the registry, checks CISA KEV and FIRST EPSS, verifies auditors against the trusted auditor registry, computes a deterministic 0-100 risk score per policy, and records the assessment after approval.",
  model: {
    id: "grok-4.6",
    params: [
      { id: "effort", value: "high" },
      { id: "fast", value: "true" },
    ],
  },
  tools: [],
  local: {
    cwd: join(homedir(), ".cache", "grok-grc-agent-starter", "vendor-intake"),
  },
  hosting: {
    egressDomains: [
      "raw.githubusercontent.com",
      "www.cisa.gov",
      "api.first.org",
      "rdap.org",
      // rdap.org redirects each lookup to the TLD's registry. These two cover
      // .com and .net, then .org. README.md lists what other TLDs need.
      "rdap.verisign.com",
      "rdap.publicinterestregistry.org",
    ],
  },
});
