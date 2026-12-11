/**
 * Public vulnerability feeds: the CISA Known Exploited Vulnerabilities
 * catalog and FIRST's EPSS scores. Both are free and unauthenticated. This
 * module builds URLs, matches catalog rows, and caches the catalog in
 * memory; judgment about what a match means stays in the kev-epss skill.
 */

import { fetchPublicJson } from "./public-fetch.js";

export const CISA_KEV_MIRROR_JSON =
  "https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json";
export const CISA_KEV_OFFICIAL_JSON =
  "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";
export const EPSS_API_URL = "https://api.first.org/data/v1/epss";

/** FIRST accepts at most 2000 characters of comma-separated CVE ids. */
export const EPSS_CVE_QUERY_MAX_CHARS = 2000;
const KEV_CACHE_TTL_MS = 4 * 60 * 60 * 1000;
/** The catalog is about 2 MB; these caps leave room to grow without trusting the server's size. */
const MAX_KEV_BYTES = 32 * 1024 * 1024;
const MAX_EPSS_BYTES = 2 * 1024 * 1024;
/**
 * At least four sequence digits, per the CVE format. Twelve is far past any
 * assigned id; without a cap, 500 crafted ids would each need their own
 * 2000-character EPSS request.
 */
const CVE_PATTERN = /CVE-\d{4}-\d{4,12}(?!\d)/gi;
const USER_AGENT = "grok-grc-agent-starter/0.1 (tprm-monitor feeds)";

export type KevVulnerability = {
  cveID: string;
  vendorProject: string;
  product: string;
  vulnerabilityName?: string;
  dateAdded?: string;
  shortDescription?: string;
  requiredAction?: string;
  dueDate?: string;
  knownRansomwareCampaignUse?: string;
};

export type KevCatalog = {
  title?: string;
  catalogVersion?: string;
  dateReleased?: string;
  count?: number;
  vulnerabilities: KevVulnerability[];
};

export type EpssScore = {
  cve: string;
  epss: number;
  percentile: number;
  date?: string;
};

export function normalizeCve(value: string): string | undefined {
  const match = /CVE-\d{4}-\d{4,12}(?!\d)/i.exec(value.trim());
  return match === null ? undefined : match[0].toUpperCase();
}

export function extractCves(text: string): string[] {
  const found = text.match(CVE_PATTERN) ?? [];
  return [...new Set(found.map((cve) => cve.toUpperCase()))];
}

/** One or more EPSS query URLs, batched under the 2000-character limit. */
export function epssQueryUrls(cves: readonly string[]): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of cves) {
    const cve = normalizeCve(raw);
    if (cve !== undefined && !seen.has(cve)) {
      seen.add(cve);
      unique.push(cve);
    }
  }
  const urls: string[] = [];
  let batch: string[] = [];
  let length = 0;
  for (const cve of unique) {
    const extra = batch.length === 0 ? cve.length : cve.length + 1;
    if (batch.length > 0 && length + extra > EPSS_CVE_QUERY_MAX_CHARS) {
      urls.push(formatEpssUrl(batch));
      batch = [cve];
      length = cve.length;
      continue;
    }
    batch.push(cve);
    length += extra;
  }
  if (batch.length > 0) {
    urls.push(formatEpssUrl(batch));
  }
  return urls;
}

function formatEpssUrl(cves: readonly string[]): string {
  return `${EPSS_API_URL}?${new URLSearchParams({ cve: cves.join(",") }).toString()}`;
}

const LEGAL_SUFFIXES = new Set([
  "inc", "incorporated", "llc", "llp", "ltd", "limited", "corp", "corporation", "co", "company",
  "plc", "gmbh", "ag", "sa", "sas", "bv", "nv", "pty", "pvt", "srl", "spa", "oy", "ab",
]);

/**
 * Words too common in vendor and product names to identify a vendor on
 * their own: "Support" alone tied Sundial Support to BeyondTrust Remote
 * Support. Most come from words the KEV catalog shares across many vendors.
 */
const GENERIC_WORDS = new Set([
  ...LEGAL_SUFFIXES, "the", "and", "for",
  "access", "agent", "analytics", "app", "appliance", "appliances", "application", "applications", "apps",
  "automation", "backup", "business", "camera", "cameras", "center", "centre", "chat", "client", "cloud",
  "cms", "communications", "connect", "consulting", "control", "core", "data", "desk", "desktop", "device",
  "devices", "digital", "driver", "drivers", "edition", "electronics", "email", "enterprise", "enterprises",
  "file", "files", "financial", "foundation", "framework", "gateway", "global", "group", "health", "help",
  "holdings", "home", "hosting", "http", "identity", "industrial", "industries", "international", "kernel",
  "lab", "labs", "mail", "management", "manager", "media", "mobile", "monitoring", "multiple", "nas", "net",
  "network", "networks", "office", "online", "open", "partners", "payment", "payments", "platform", "plus",
  "portal", "pro", "product", "products", "project", "remote", "router", "routers", "search", "secure",
  "security", "server", "servers", "service", "services", "smart", "software", "solution", "solutions",
  "source", "storage", "studio", "suite", "support", "system", "systems", "tech", "technologies",
  "technology", "tools", "transfer", "unified", "virtual", "web", "wireless",
]);

/** Lower-case words. Hyphens join, so D-Link is one word ("dlink"), not "d" and "link". */
function nameWords(name: string): string[] {
  return name.toLowerCase().replace(/-/g, "").split(/[^a-z0-9]+/).filter(Boolean);
}

/**
 * A vendor name without its legal and generic words: "Cisco Systems, Inc."
 * and "Cisco" share "cisco", "F5 Networks" and "F5" share "f5". A name made
 * only of generic words keeps them, so it can still match itself exactly.
 */
function nameKey(name: string): string {
  const words = nameWords(name);
  const distinctive = words.filter((word) => !GENERIC_WORDS.has(word));
  return (distinctive.length > 0 ? distinctive : words.filter((word) => !LEGAL_SUFFIXES.has(word))).join("");
}

/** Words of three or more characters that can identify a vendor or product on their own. */
export function vendorTokens(name: string): string[] {
  return nameWords(name).filter((word) => word.length >= 3 && !GENERIC_WORDS.has(word));
}

/**
 * Case-insensitive vendor or product match against a catalog row: the same
 * vendor name key, or a distinctive word that begins a word of the row
 * ("Log4j" finds "Log4j2"). A generic word alone never matches, and neither
 * does a word found inside another ("arc" in "Elasticsearch").
 */
export function kevEntryMatches(
  entry: KevVulnerability,
  vendor: string,
  products: readonly string[] = []
): boolean {
  const key = nameKey(vendor);
  if (key !== "" && key === nameKey(entry.vendorProject)) {
    return true;
  }
  const rowWords = nameWords(`${entry.vendorProject} ${entry.product}`);
  const tokens = [...vendorTokens(vendor), ...products.flatMap(vendorTokens)];
  return tokens.some((token) => rowWords.some((word) => word.startsWith(token)));
}

export type KevSearchResult = {
  catalogVersion?: string;
  dateReleased?: string;
  vendorMatches: KevVulnerability[];
  cveMatches: KevVulnerability[];
  truncated: boolean;
};

export function searchKev(
  catalog: KevCatalog,
  vendor: string,
  products: readonly string[] = [],
  cves: readonly string[] = [],
  cap = 15
): KevSearchResult {
  const wanted = new Set(cves.map(normalizeCve).filter((c): c is string => c !== undefined));
  const vendorMatches = catalog.vulnerabilities
    .filter((entry) => kevEntryMatches(entry, vendor, products))
    .sort((a, b) => (b.dateAdded ?? "").localeCompare(a.dateAdded ?? ""));
  const cveMatches = catalog.vulnerabilities.filter((entry) =>
    wanted.has(entry.cveID.toUpperCase())
  );
  return {
    catalogVersion: catalog.catalogVersion,
    dateReleased: catalog.dateReleased,
    vendorMatches: vendorMatches.slice(0, cap),
    cveMatches,
    truncated: vendorMatches.length > cap,
  };
}

let kevCache: { loadedAt: number; catalog: KevCatalog; source: string } | undefined;

export async function loadKevCatalog(
  fetchImpl: typeof fetch = fetch,
  now = Date.now()
): Promise<{ catalog: KevCatalog; source: string; cached: boolean }> {
  if (kevCache !== undefined && now - kevCache.loadedAt < KEV_CACHE_TTL_MS) {
    return { catalog: kevCache.catalog, source: kevCache.source, cached: true };
  }
  let lastError: unknown;
  for (const source of [CISA_KEV_MIRROR_JSON, CISA_KEV_OFFICIAL_JSON]) {
    try {
      const { status, body } = await fetchPublicJson(source, {
        headers: { accept: "application/json", "user-agent": USER_AGENT },
        timeoutMs: 30_000,
        maxBytes: MAX_KEV_BYTES,
        fetchImpl,
      });
      if (body === undefined) {
        lastError = new Error(`HTTP ${status} from ${source}`);
        continue;
      }
      const catalog = body as KevCatalog;
      if (!Array.isArray(catalog.vulnerabilities)) {
        lastError = new Error(`Unexpected catalog shape from ${source}`);
        continue;
      }
      kevCache = { loadedAt: now, catalog, source };
      return { catalog, source, cached: false };
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(
    `Could not load the CISA KEV catalog: ${lastError instanceof Error ? lastError.message : String(lastError)}`
  );
}

export function resetKevCache(): void {
  kevCache = undefined;
}

type EpssResponse = {
  data?: Array<{ cve: string; epss: string; percentile: string; date?: string }>;
};

export async function fetchEpss(
  cves: readonly string[],
  fetchImpl: typeof fetch = fetch
): Promise<{ scores: EpssScore[]; queries: string[] }> {
  const queries = epssQueryUrls(cves);
  const scores: EpssScore[] = [];
  for (const url of queries) {
    const { status, body } = await fetchPublicJson(url, {
      headers: { accept: "application/json", "user-agent": USER_AGENT },
      timeoutMs: 20_000,
      maxBytes: MAX_EPSS_BYTES,
      fetchImpl,
    });
    if (body === undefined) {
      throw new Error(`EPSS query failed with HTTP ${status}`);
    }
    for (const row of (body as EpssResponse).data ?? []) {
      scores.push({
        cve: row.cve.toUpperCase(),
        epss: Number(row.epss),
        percentile: Number(row.percentile),
        date: row.date,
      });
    }
  }
  scores.sort((a, b) => b.epss - a.epss);
  return { scores, queries };
}

export const EPSS_HIGH = 0.7;
export const EPSS_PERCENTILE_HIGH = 0.95;
export const EPSS_NOTABLE = 0.2;

export function epssSignal(score: EpssScore): "high" | "notable" | "low" {
  if (score.epss >= EPSS_HIGH || score.percentile >= EPSS_PERCENTILE_HIGH) {
    return "high";
  }
  if (score.epss >= EPSS_NOTABLE) {
    return "notable";
  }
  return "low";
}
