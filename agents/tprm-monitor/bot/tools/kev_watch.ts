import { defineTool } from "@grok/agent-sdk/tools";
import { z } from "zod";
import { loadRegistry } from "../lib/registry.js";
import { kevEntryMatches, loadKevCatalog, type KevVulnerability } from "../lib/vuln-feeds.js";

export default defineTool({
  description:
    "Check the live CISA Known Exploited Vulnerabilities catalog for entries added in the last N days whose vendorProject or product matches a vendor in the registry. Returns matches grouped by registry vendor with the catalog date. A shared word is not a match; confirm the vendorProject is really that vendor.",
  effect: "read",
  inputSchema: z.object({
    sinceDays: z.number().int().min(1).max(3650).default(30),
    includeRetired: z.boolean().default(false),
  }),
  async execute({ sinceDays, includeRetired }) {
    const { catalog, source, cached } = await loadKevCatalog();
    const since = new Date(Date.now() - sinceDays * 86_400_000).toISOString().slice(0, 10);
    const recent = catalog.vulnerabilities.filter((entry) => (entry.dateAdded ?? "") >= since);
    const vendors = loadRegistry().filter((row) => includeRetired || row.status !== "Retired");
    const matches: Array<{ slug: string; vendor: string; entries: KevVulnerability[] }> = [];
    for (const row of vendors) {
      const entries = recent.filter((entry) => kevEntryMatches(entry, row.name));
      if (entries.length > 0) {
        matches.push({ slug: row.slug, vendor: row.name, entries: entries.slice(0, 15) });
      }
    }
    return {
      source,
      cached,
      catalogVersion: catalog.catalogVersion,
      dateReleased: catalog.dateReleased,
      since,
      recentEntries: recent.length,
      vendorsChecked: vendors.length,
      matchCount: matches.length,
      matches,
      note:
        matches.length === 0
          ? `No KEV entries added since ${since} match a registered vendor (catalog ${catalog.catalogVersion ?? "unknown"}).`
          : "Verify each vendorProject before raising it; then open the reassessment skill for affected vendors.",
    };
  },
});
