import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Locates the shared company/ folder. `GRC_DEMO_COMPANY_DIR` wins; otherwise
 * walk up from this file until a folder with profile.json appears. This is
 * the one place to change when pointing the demo at a real organization.
 */
export function companyDir(): string {
  const override = process.env.GRC_DEMO_COMPANY_DIR;
  if (override !== undefined && override.trim() !== "") {
    return resolve(override);
  }
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 10; depth += 1) {
    const candidate = join(dir, "company");
    if (existsSync(join(candidate, "profile.json"))) {
      return candidate;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  throw new Error(
    "company/ folder not found. Set GRC_DEMO_COMPANY_DIR to a folder that contains profile.json."
  );
}

export function companyPath(...segments: string[]): string {
  return join(companyDir(), ...segments);
}

export function readCompanyJson<T>(...segments: string[]): T {
  return JSON.parse(readFileSync(companyPath(...segments), "utf8")) as T;
}

export function readCompanyText(...segments: string[]): string {
  return readFileSync(companyPath(...segments), "utf8");
}

export type CompanyProfile = {
  name: string;
  shortName: string;
  product: string;
  domain: string;
  website: string;
  trustCenterUrl: string;
  statusPageUrl: string;
  securityContact: string;
  vulnerabilityReports: string;
  tprmMailbox: string;
  certifications: {
    held: Array<{ name: string; scope: string; access: string }>;
    notHeld: Array<{ name: string; position: string }>;
  };
  owners: Record<string, string>;
  /** YYYY-MM-DD. When set, fixture date comparisons use this day instead of the wall clock. */
  asOf?: string;
};

export function companyProfile(): CompanyProfile {
  return readCompanyJson<CompanyProfile>("profile.json");
}

const AS_OF_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Profile `asOf` when it is a calendar date. Missing or malformed means "use the wall clock". */
export function profileAsOf(profile: { asOf?: unknown } = companyProfile()): string | undefined {
  if (typeof profile.asOf !== "string") {
    return undefined;
  }
  const trimmed = profile.asOf.trim();
  return AS_OF_DATE.test(trimmed) ? trimmed : undefined;
}

/**
 * Instant for comparing fixture dates (assessment age, reassessment due).
 * Pinned to `profile.asOf` at UTC midnight when that field is set.
 */
export function fixtureNow(now = new Date()): Date {
  const asOf = profileAsOf();
  return asOf === undefined ? now : new Date(`${asOf}T00:00:00.000Z`);
}

/** Calendar day from {@link fixtureNow}. */
export function fixtureToday(now = new Date()): string {
  return profileAsOf() ?? now.toISOString().slice(0, 10);
}
