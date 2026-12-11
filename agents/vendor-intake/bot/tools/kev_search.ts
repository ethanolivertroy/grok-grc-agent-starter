import { defineTool } from "@grok/agent-sdk/tools";
import { z } from "zod";
import { loadKevCatalog, searchKev } from "../lib/vuln-feeds.js";

export default defineTool({
  description:
    "Search the CISA Known Exploited Vulnerabilities catalog (live, public) for this vendor's products and for specific CVE ids. Returns the catalog date, up to 15 most recent vendor-product matches with ransomware flags, and any exact CVE matches. A match on another vendor's product is not a finding against this vendor.",
  effect: "read",
  inputSchema: z.object({
    vendor: z.string().trim().min(2).max(200),
    products: z.array(z.string().trim().min(2).max(100)).max(20).default([]),
    cves: z.array(z.string().trim()).max(200).default([]),
  }),
  async execute({ vendor, products, cves }) {
    const { catalog, source, cached } = await loadKevCatalog();
    const result = searchKev(catalog, vendor, products, cves);
    return {
      source,
      cached,
      catalogVersion: result.catalogVersion,
      dateReleased: result.dateReleased,
      totalEntries: catalog.vulnerabilities.length,
      vendorMatchCount: result.vendorMatches.length,
      truncated: result.truncated,
      vendorMatches: result.vendorMatches,
      cveMatches: result.cveMatches,
      note:
        result.vendorMatches.length === 0 && result.cveMatches.length === 0
          ? `No CISA KEV entries for "${vendor}" or the supplied CVEs as of catalog ${result.catalogVersion ?? "unknown"}.`
          : "Confirm each vendorProject/product is actually this vendor before treating it as a finding.",
    };
  },
});
