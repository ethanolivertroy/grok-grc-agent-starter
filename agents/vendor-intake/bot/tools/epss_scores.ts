import { defineTool } from "@grok/agent-sdk/tools";
import { z } from "zod";
import { epssSignal, fetchEpss } from "../lib/vuln-feeds.js";

export default defineTool({
  description:
    "Fetch current FIRST EPSS exploit-probability scores (live, public) for a list of CVE ids. Returns epss (0 to 1, probability of exploitation in the next 30 days), percentile, and a signal: high (epss >= 0.70 or percentile >= 0.95), notable (epss >= 0.20), or low. Call it with every CVE gathered from KEV and research; skip it when there are none.",
  effect: "read",
  inputSchema: z.object({
    cves: z.array(z.string().trim()).min(1).max(500),
  }),
  async execute({ cves }) {
    const { scores, queries } = await fetchEpss(cves);
    const requested = new Set(cves.map((c) => c.toUpperCase()));
    const returned = new Set(scores.map((s) => s.cve));
    return {
      queries,
      count: scores.length,
      missing: [...requested].filter((cve) => !returned.has(cve)),
      scores: scores.map((score) => ({ ...score, signal: epssSignal(score) })),
    };
  },
});
