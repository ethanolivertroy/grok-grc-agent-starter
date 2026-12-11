import assert from "node:assert/strict";
import { test } from "node:test";
import {
  epssQueryUrls,
  epssSignal,
  extractCves,
  fetchEpss,
  kevEntryMatches,
  loadKevCatalog,
  resetKevCache,
  searchKev,
  type KevCatalog,
} from "./vuln-feeds.js";

const catalog: KevCatalog = {
  catalogVersion: "2026.09.19",
  dateReleased: "2026-09-19T00:00:00.0000Z",
  vulnerabilities: [
    { cveID: "CVE-2024-0001", vendorProject: "Fathomsearch", product: "Search Appliance", dateAdded: "2024-03-01", knownRansomwareCampaignUse: "Known" },
    { cveID: "CVE-2023-0002", vendorProject: "Fathomsearch", product: "Connector", dateAdded: "2023-05-01", knownRansomwareCampaignUse: "Unknown" },
    { cveID: "CVE-2022-0003", vendorProject: "Other Vendor Inc", product: "Widget", dateAdded: "2022-01-01" },
  ],
};

test("extractCves de-duplicates and upper-cases", () => {
  assert.deepEqual(extractCves("see cve-2024-0001 and CVE-2024-0001, CVE-2023-0002"), [
    "CVE-2024-0001",
    "CVE-2023-0002",
  ]);
});

test("generic tokens never match the whole catalog", () => {
  const entry = catalog.vulnerabilities[2]!;
  assert.equal(kevEntryMatches(entry, "Inc"), false);
  assert.equal(kevEntryMatches(entry, "Other Vendor"), true);
  assert.equal(kevEntryMatches(entry, "Fathomsearch", ["Widget"]), true);
});

const row = (vendorProject: string, product: string) => ({ cveID: "CVE-2026-0000", vendorProject, product });

test("a generic word shared with another vendor's row is not a match", () => {
  // Live KEV 2026.10.21 tied the fixture vendor Sundial Support to CVE-2026-102764 on "support" alone.
  assert.equal(kevEntryMatches(row("BeyondTrust", "Remote Support"), "Sundial Support"), false);
  assert.equal(kevEntryMatches(row("BeyondTrust", "Remote Support"), "Sundial Support", ["Remote Support"]), false);
  assert.equal(kevEntryMatches(row("Zoho", "ManageEngine ServiceDesk Plus (SDP) / SupportCenter Plus"), "Sundial Support"), false);
  assert.equal(kevEntryMatches(row("Veeam", "Backup & Replication"), "Northgate Backup"), false);
  assert.equal(kevEntryMatches(row("Hitachi Vantara", "Pentaho Business Analytics (BA) Server"), "Pinebridge Analytics"), false);
  assert.equal(kevEntryMatches(row("Palo Alto Networks", "PAN-OS"), "Juniper Networks"), false);
  assert.equal(kevEntryMatches(row("TP-Link", "TL-WR841N"), "D-Link Corporation"), false);
  assert.equal(kevEntryMatches(row("Elastic", "Elasticsearch"), "Arc"), false);
});

test("real vendor and product matches still work", () => {
  assert.equal(kevEntryMatches(row("BeyondTrust", "Remote Support"), "BeyondTrust Corporation"), true);
  assert.equal(kevEntryMatches(row("Cisco", "IOS XE Software"), "Cisco Systems, Inc."), true);
  assert.equal(kevEntryMatches(row("Palo Alto Networks", "PAN-OS"), "Palo Alto Networks, Inc."), true);
  assert.equal(kevEntryMatches(row("D-Link", "DIR-823X"), "D-Link Corporation"), true);
  assert.equal(kevEntryMatches(row("F5", "BIG-IP"), "F5 Networks"), true);
  assert.equal(kevEntryMatches(row("Microsoft", "Exchange Server"), "Microsoft Corporation"), true);
  assert.equal(kevEntryMatches(row("Apache", "Log4j2"), "Some Reseller", ["Log4j"]), true);
  assert.equal(kevEntryMatches(row("Progress", "MOVEit Transfer"), "Progress Software Corporation"), true);
});

test("searchKev returns vendor matches newest first and cve matches by id", () => {
  const result = searchKev(catalog, "Fathomsearch", [], ["cve-2022-0003"]);
  assert.deepEqual(result.vendorMatches.map((v) => v.cveID), ["CVE-2024-0001", "CVE-2023-0002"]);
  assert.deepEqual(result.cveMatches.map((v) => v.cveID), ["CVE-2022-0003"]);
  assert.equal(result.truncated, false);
});

test("epss urls batch under 2000 characters", () => {
  const many = Array.from({ length: 300 }, (_, i) => `CVE-2024-${String(10000 + i)}`);
  const urls = epssQueryUrls(many);
  assert.ok(urls.length >= 2);
  for (const url of urls) {
    assert.ok(new URL(url).searchParams.get("cve")!.length <= 2000);
  }
  assert.deepEqual(epssQueryUrls(["nope"]), []);
});

test("crafted long CVE ids cannot fan out into hundreds of EPSS requests", () => {
  const huge = Array.from({ length: 500 }, (_, i) => `CVE-2024-${String(i).padStart(2000, "9")}`);
  assert.deepEqual(epssQueryUrls(huge), []);
  assert.deepEqual(extractCves(`see ${huge[0]}`), []);
  const longest = Array.from({ length: 500 }, (_, i) => `CVE-2024-${String(100_000_000_000 + i)}`);
  assert.ok(epssQueryUrls(longest).length <= 6);
  assert.deepEqual(extractCves("CVE-2026-102764 and CVE-2024-3094"), ["CVE-2026-102764", "CVE-2024-3094"]);
});

test("epss signal thresholds", () => {
  assert.equal(epssSignal({ cve: "x", epss: 0.9, percentile: 0.5 }), "high");
  assert.equal(epssSignal({ cve: "x", epss: 0.1, percentile: 0.96 }), "high");
  assert.equal(epssSignal({ cve: "x", epss: 0.3, percentile: 0.5 }), "notable");
  assert.equal(epssSignal({ cve: "x", epss: 0.01, percentile: 0.1 }), "low");
});

test("fetchEpss parses and sorts", async () => {
  const fake = (async () =>
    new Response(
      JSON.stringify({
        data: [
          { cve: "CVE-2023-0002", epss: "0.1", percentile: "0.4" },
          { cve: "CVE-2024-0001", epss: "0.8", percentile: "0.99" },
        ],
      }),
      { status: 200 }
    )) as typeof fetch;
  const { scores } = await fetchEpss(["CVE-2023-0002", "CVE-2024-0001"], fake);
  assert.deepEqual(scores.map((s) => s.cve), ["CVE-2024-0001", "CVE-2023-0002"]);
});

test("loadKevCatalog falls back to the official feed and caches", async () => {
  resetKevCache();
  let calls = 0;
  const fake = (async (url: string | URL | Request) => {
    calls += 1;
    if (String(url).includes("githubusercontent")) {
      return new Response("", { status: 503 });
    }
    return new Response(JSON.stringify(catalog), { status: 200 });
  }) as typeof fetch;
  const first = await loadKevCatalog(fake, 1_000);
  assert.equal(first.cached, false);
  assert.match(first.source, /cisa\.gov/);
  const second = await loadKevCatalog(fake, 2_000);
  assert.equal(second.cached, true);
  assert.equal(calls, 2);
  resetKevCache();
});

test("an oversized catalog or a redirect to plain http is refused, not loaded", async () => {
  resetKevCache();
  const urls: string[] = [];
  const fake = (async (url: string | URL | Request) => {
    urls.push(String(url));
    if (String(url).includes("githubusercontent")) {
      return new Response(null, { status: 302, headers: { location: "http://mirror.example.org/kev.json" } });
    }
    return new Response("{}", { headers: { "content-length": String(64 * 1024 * 1024) } });
  }) as typeof fetch;
  await assert.rejects(loadKevCatalog(fake, 1_000), /larger than 33554432 bytes/);
  assert.equal(urls.length, 2);
  assert.ok(!urls.some((url) => url.startsWith("http:")));
  resetKevCache();
});
