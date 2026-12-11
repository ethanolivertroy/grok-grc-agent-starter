import { defineTool } from "@grok/agent-sdk/tools";
import { z } from "zod";
import { lookupDomain } from "../lib/rdap.js";

export default defineTool({
  description:
    "Look up a domain's registration date, age, and registrar over public RDAP (no credentials). A very new domain is a caution signal for a vendor with a thin footprint. `found: false` means no RDAP record (reserved TLD or unregistered), which is 'age unknown', not a red flag by itself.",
  effect: "read",
  inputSchema: z.object({
    domain: z
      .string()
      .trim()
      .min(3)
      .max(253)
      .describe("A host or domain, for example harborview-bank.example"),
  }),
  async execute({ domain }) {
    return lookupDomain(domain);
  },
});
