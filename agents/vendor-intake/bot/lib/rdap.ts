/**
 * Domain registration lookup over public RDAP. rdap.org is a bootstrap
 * redirector run by the RDAP community: it answers with a redirect to the
 * registry that owns the TLD, and the lookup follows it. No key, no account.
 * Only https hops are followed, so a TLD whose registry serves RDAP over
 * plain http (.kg and .mg today) reports a failed lookup instead of data an
 * on-path attacker could rewrite.
 *
 * Reserved and fictional TLDs (like the .example domains in the fixtures)
 * have no registry, so the lookup reports `found: false`. Callers treat
 * that as "age unknown", never as a red flag on its own.
 */

import { domainToASCII } from "node:url";
import { fetchPublicJson } from "./public-fetch.js";

export const RDAP_BOOTSTRAP = "https://rdap.org/domain/";
const MAX_RDAP_BYTES = 2 * 1024 * 1024;
/** LDH labels ending in an alphabetic TLD: the only names a registry holds, and safe in a URL path. */
const DOMAIN_NAME = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export type DomainLookup = {
  domain: string;
  registrableDomain: string;
  found: boolean;
  registeredOn?: string;
  ageDays?: number;
  expiresOn?: string;
  status?: string[];
  registrar?: string;
  source: string;
  note?: string;
};

type RdapEvent = { eventAction?: string; eventDate?: string };
type RdapEntity = { roles?: string[]; vcardArray?: unknown };
type RdapResponse = {
  ldhName?: string;
  status?: string[];
  events?: RdapEvent[];
  entities?: RdapEntity[];
};

const SECOND_LEVEL_PUBLIC = new Set(["co", "com", "org", "net", "ac", "gov", "edu"]);

/** Naive registrable-domain reduction: good enough for a triage signal. */
export function registrableDomain(host: string): string {
  const labels = host.trim().toLowerCase().replace(/\.$/, "").split(".").filter(Boolean);
  if (labels.length <= 2) {
    return labels.join(".");
  }
  const tld = labels[labels.length - 1]!;
  const second = labels[labels.length - 2]!;
  if (tld.length === 2 && SECOND_LEVEL_PUBLIC.has(second)) {
    return labels.slice(-3).join(".");
  }
  return labels.slice(-2).join(".");
}

/** ASCII form of a bare domain name, or undefined when the input carries URL syntax or is not a name. */
function asciiDomainName(name: string): string | undefined {
  if (/[\s/\\?#@:%[\]]/.test(name)) {
    return undefined;
  }
  const ascii = domainToASCII(name);
  return DOMAIN_NAME.test(ascii) ? ascii : undefined;
}

export function ageInDays(registeredOn: string, now = new Date()): number {
  const then = new Date(registeredOn).getTime();
  return Math.max(0, Math.floor((now.getTime() - then) / 86_400_000));
}

function registrarName(entities: RdapEntity[] | undefined): string | undefined {
  const registrar = entities?.find((entity) => entity.roles?.includes("registrar"));
  const vcard = registrar?.vcardArray;
  if (!Array.isArray(vcard) || !Array.isArray(vcard[1])) {
    return undefined;
  }
  for (const item of vcard[1] as unknown[]) {
    if (Array.isArray(item) && item[0] === "fn" && typeof item[3] === "string") {
      return item[3];
    }
  }
  return undefined;
}

export function parseRdap(domain: string, body: RdapResponse, now = new Date()): DomainLookup {
  const registration = body.events?.find((e) => e.eventAction === "registration")?.eventDate;
  const expiration = body.events?.find((e) => e.eventAction === "expiration")?.eventDate;
  const result: DomainLookup = {
    domain,
    registrableDomain: registrableDomain(domain),
    found: true,
    status: body.status,
    registrar: registrarName(body.entities),
    source: `${RDAP_BOOTSTRAP}${registrableDomain(domain)}`,
  };
  if (registration !== undefined) {
    result.registeredOn = registration.slice(0, 10);
    result.ageDays = ageInDays(registration, now);
  }
  if (expiration !== undefined) {
    result.expiresOn = expiration.slice(0, 10);
  }
  return result;
}

export async function lookupDomain(
  domain: string,
  fetchImpl: typeof fetch = fetch
): Promise<DomainLookup> {
  const target = registrableDomain(domain);
  const notFound: DomainLookup = {
    domain,
    registrableDomain: target,
    found: false,
    source: `${RDAP_BOOTSTRAP}${target}`,
  };
  const name = asciiDomainName(target);
  if (name === undefined) {
    return { ...notFound, note: "Not a valid domain name." };
  }
  try {
    const { status, body } = await fetchPublicJson(`${RDAP_BOOTSTRAP}${name}`, {
      headers: {
        accept: "application/rdap+json, application/json",
        // Some registries reject requests with no User-Agent.
        "user-agent": "grok-grc-agent-starter/0.1 (vendor-intake domain_lookup)",
      },
      timeoutMs: 8_000,
      maxBytes: MAX_RDAP_BYTES,
      fetchImpl,
    });
    if (status === 404) {
      return {
        ...notFound,
        note: "No RDAP record. The TLD may be reserved (for example .example) or the domain is unregistered.",
      };
    }
    if (body === undefined) {
      return { ...notFound, note: `RDAP lookup failed with HTTP ${status}.` };
    }
    return parseRdap(domain, body as RdapResponse);
  } catch (error) {
    return {
      ...notFound,
      note: `RDAP lookup failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
