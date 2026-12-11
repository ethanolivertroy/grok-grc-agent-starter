import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { companyPath, fixtureNow, readCompanyJson } from "./company.js";

/**
 * Vendor registry: the tracked fixture plus a gitignored overlay
 * (registry.local.json) that holds rows the agent added or changed after a
 * human approved. Swap this file for your TPRM platform's API.
 */

export type VendorRow = {
  slug: string;
  name: string;
  website: string;
  category: string;
  dataAccess: string;
  tier: "Tier 1" | "Tier 2";
  inherentRisk: "HIGH" | "MEDIUM" | "LOW";
  residualRisk: "HIGH" | "MEDIUM" | "LOW";
  /** Deterministic 0-100 scores from compute_risk_score, when scored by the engine. */
  inherentScore?: number;
  residualScore?: number;
  scoreVersion?: string;
  status: string;
  assessedOn: string;
  nextReassessment: string | null;
  evidence: string[];
  businessOwner: string;
  notes: string;
  /** Who approved record_assessment writing this row, from ctx.approvedBy. */
  recordedBy?: string;
  /** Who approved the latest update_vendor_status change, from ctx.approvedBy. */
  updatedBy?: string;
};

type RegistryFile = { version: number; updatedAt: string; vendors: VendorRow[] };
type Overlay = { vendors: VendorRow[]; patches: Record<string, Partial<VendorRow>> };

const OVERLAY = ["vendors", "registry.local.json"] as const;

export function readOverlay(): Overlay {
  const path = companyPath(...OVERLAY);
  if (!existsSync(path)) {
    return { vendors: [], patches: {} };
  }
  return JSON.parse(readFileSync(path, "utf8")) as Overlay;
}

function writeOverlay(overlay: Overlay): void {
  writeFileSync(companyPath(...OVERLAY), `${JSON.stringify(overlay, null, 2)}\n`, "utf8");
}

export function loadRegistry(): VendorRow[] {
  const base = readCompanyJson<RegistryFile>("vendors", "registry.json").vendors;
  const overlay = readOverlay();
  const merged = new Map<string, VendorRow>();
  for (const row of [...base, ...overlay.vendors]) {
    merged.set(row.slug, row);
  }
  for (const [slug, patch] of Object.entries(overlay.patches)) {
    const existing = merged.get(slug);
    if (existing !== undefined) {
      merged.set(slug, { ...existing, ...patch });
    }
  }
  return [...merged.values()];
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function nameTokens(name: string): string[] {
  return slugify(name)
    .split("-")
    .filter((token) => token.length >= 3);
}

/** Exact slug, exact name, or a shared distinctive name token. */
export function findVendor(query: string, rows = loadRegistry()): VendorRow[] {
  const slug = slugify(query);
  const exact = rows.filter((row) => row.slug === slug || row.name.toLowerCase() === query.trim().toLowerCase());
  if (exact.length > 0) {
    return exact;
  }
  const tokens = new Set(nameTokens(query));
  return rows.filter((row) => nameTokens(row.name).some((token) => tokens.has(token)));
}

export function daysSince(isoDate: string, now = fixtureNow()): number {
  const then = new Date(`${isoDate}T00:00:00Z`).getTime();
  return Math.floor((now.getTime() - then) / 86_400_000);
}

export function recentlyAssessed(row: VendorRow, windowDays = 30, now = fixtureNow()): boolean {
  return row.assessedOn !== "" && daysSince(row.assessedOn, now) <= windowDays;
}

export function upsertVendorRow(row: VendorRow): void {
  const overlay = readOverlay();
  overlay.vendors = overlay.vendors.filter((existing) => existing.slug !== row.slug);
  overlay.vendors.push(row);
  delete overlay.patches[row.slug];
  writeOverlay(overlay);
}

export function patchVendorRow(slug: string, patch: Partial<VendorRow>): void {
  const overlay = readOverlay();
  overlay.patches[slug] = { ...(overlay.patches[slug] ?? {}), ...patch };
  writeOverlay(overlay);
}

export function assessmentsDir(): string {
  const dir = companyPath("vendors", "assessments");
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function addMonths(isoDate: string, months: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
}

/** Wall-clock day stamped on approval-gated writes. Ignores profile.asOf. */
export function today(): string {
  return new Date().toISOString().slice(0, 10);
}
