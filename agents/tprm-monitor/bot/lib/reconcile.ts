import { fixtureNow, readCompanyJson } from "./company.js";
import { slugify, type VendorRow } from "./registry.js";

export type DetectedIntegration = { vendor: string; signals: string[] };
type ScanFile = { scannedAt: string; method: string; integrations: DetectedIntegration[] };

export function loadScan(): ScanFile {
  return readCompanyJson<ScanFile>("vendors", "detected-integrations.json");
}

export type Reconciliation = {
  scannedAt: string;
  matched: Array<{ vendor: string; slug: string; status: string; signals: string[] }>;
  unregistered: DetectedIntegration[];
  notDetected: Array<{ slug: string; name: string; status: string }>;
  retiredStillDetected: Array<{ vendor: string; slug: string; signals: string[] }>;
};

/**
 * Join a scan against the registry by normalized name. Active registry
 * rows missing from the scan are worth a question; retired rows missing
 * from the scan are expected; retired rows still detected are a finding.
 */
export function reconcile(rows: VendorRow[], scan: ScanFile): Reconciliation {
  const bySlug = new Map(rows.map((row) => [row.slug, row]));
  const seen = new Set<string>();
  const result: Reconciliation = {
    scannedAt: scan.scannedAt,
    matched: [],
    unregistered: [],
    notDetected: [],
    retiredStillDetected: [],
  };
  for (const integration of scan.integrations) {
    const slug = slugify(integration.vendor);
    const row = bySlug.get(slug);
    if (row === undefined) {
      result.unregistered.push(integration);
      continue;
    }
    seen.add(slug);
    if (row.status === "Retired") {
      result.retiredStillDetected.push({ vendor: row.name, slug, signals: integration.signals });
    } else {
      result.matched.push({ vendor: row.name, slug, status: row.status, signals: integration.signals });
    }
  }
  for (const row of rows) {
    if (!seen.has(row.slug) && row.status !== "Retired") {
      result.notDetected.push({ slug: row.slug, name: row.name, status: row.status });
    }
  }
  return result;
}

export type DueReport = {
  today: string;
  withinDays: number;
  overdue: Array<VendorRow & { daysOverdue: number }>;
  dueSoon: Array<VendorRow & { daysUntilDue: number }>;
};

export function reassessmentsDue(rows: VendorRow[], withinDays: number, now = fixtureNow()): DueReport {
  const today = now.toISOString().slice(0, 10);
  const todayMs = new Date(`${today}T00:00:00Z`).getTime();
  const report: DueReport = { today, withinDays, overdue: [], dueSoon: [] };
  for (const row of rows) {
    if (row.nextReassessment === null || row.status === "Retired") {
      continue;
    }
    const dueMs = new Date(`${row.nextReassessment}T00:00:00Z`).getTime();
    const delta = Math.round((dueMs - todayMs) / 86_400_000);
    if (delta < 0) {
      report.overdue.push({ ...row, daysOverdue: -delta });
    } else if (delta <= withinDays) {
      report.dueSoon.push({ ...row, daysUntilDue: delta });
    }
  }
  report.overdue.sort((a, b) => b.daysOverdue - a.daysOverdue);
  report.dueSoon.sort((a, b) => a.daysUntilDue - b.daysUntilDue);
  return report;
}
