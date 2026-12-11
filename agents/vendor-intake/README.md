# Vendor Intake Agent

Point-in-time security assessment of a new vendor for the fictional
Meridian Software: parse the intake, dedup against the registry, check
public exploit feeds, verify auditors against the trusted auditor
registry, compute a deterministic 0-100 risk score per policy, write the
assessment, and record it after approval.

What it shows:

- a multi-step procedure split into six small skills the model opens in
  order (`parse-intake`, `research-vendor`, `kev-epss`, `verify-auditor`,
  `rate-vendor`, `write-assessment`) instead of one long prompt
- live public feeds with no credentials: the CISA Known Exploited
  Vulnerabilities catalog (cached 4 hours) and FIRST EPSS scores (batched
  under the API's 2000-character limit), plus RDAP for domain age
- a curated **trusted auditor registry** (`company/vendors/auditors.json`
  and `lookup_auditor`) with conservative name normalization, per-evidence-
  type trust (`soc2`, `iso27001`, `other`), location disambiguation for
  shared names, and public verification next steps for unknown firms
- a **deterministic 0-100 risk-scoring engine** (`bot/lib/risk-score.ts`
  and `compute_risk_score`) that encodes inherent risk, threat signals,
  auditor trust, report age, policy floors, lowering caps, and
  reassessment cadence in tested TypeScript so the same evidence always
  yields the same score and band
- deterministic helpers in `bot/lib/vuln-feeds.ts` (URL building, CVE
  extraction, vendor matching that ignores generic tokens) with unit tests,
  while judgment stays in the skills
- an approval-gated write (`record_assessment`) that validates score/band
  agreement, refuses inherent HIGH as residual LOW, and writes an
  assessment file plus a registry row with status "Assessed, pending
  approval"

## Run

```bash
npm install            # from the repo root
npx agent-sdk serve --dir agents/vendor-intake --dev
# playground: http://127.0.0.1:3000/vendor-intake/playground
```

Paste this intake into the playground. It is the same text as the "New
vendor request" Slack suggested prompt and the smoke eval input.

```text
New Vendor Intake Request
Vendor Name: Fathomsearch
Website: https://fathomsearch.example
Vendor Contact Email: sales@fathomsearch.example
Submitted By: platform-eng@meridian.example
Data Sensitivity: Confidential
Additional Notes: Search API for invoice text; sends document contents to the vendor
Type of request: SaaS annual subscription
```

Or try a real vendor name to watch `kev_search` return live catalog rows.
The fixtures only use fictional vendors and fictional auditors so the repo
never publishes a rating for a real company.

## Tools

| Tool | Effect | Does |
| --- | --- | --- |
| `lookup_vendor` | read | Registry match with a 30-day dedup flag |
| `domain_lookup` | read, live | RDAP registration date and age |
| `kev_search` | read, live | CISA KEV matches by vendor, product, and CVE |
| `epss_scores` | read, live | FIRST EPSS probability and percentile with a high / notable / low signal |
| `lookup_auditor` | read | Per-evidence-type lookup in `company/vendors/auditors.json` with location disambiguation and verification steps |
| `compute_risk_score` | read | Deterministic 0-100 inherent/residual scoring, policy floors, breakdown table, and next reassessment date |
| `record_assessment` | write, approval | Writes `company/vendors/assessments/<slug>.md` and a registry overlay row |

## Adapt it

- Rewrite `company/policies/vendor-security-policy.md`,
  `bot/lib/risk-score.ts`, and `bot/skills/rate-vendor.md` together; they
  must agree.
- Replace `company/vendors/auditors.json` with your organization's curated
  auditor registry (or load it from your own repository/API).
- Replace `bot/lib/registry.ts` with your TPRM platform's API.
- Add a web research tool or an MCP connection for OSINT; the
  `research-vendor` skill already explains how to rate when research is
  limited.
- To wake on intake posts from a contract or procurement tool, add a
  webhook channel under `bot/channels/` that posts the intake text into a
  session.

## Cursor-managed hosting

A deployed agent reaches only the hosts in `hosting.egressDomains`, so
`bot/agent.ts` lists the ones the live tools call:
`raw.githubusercontent.com` (the KEV mirror), `www.cisa.gov` (the KEV
fallback), `api.first.org` (EPSS), and `rdap.org` (RDAP). Local runs
ignore the list. In a restricted team egress mode, a team admin has to
allow these hosts, or the deploy fails and names them.

`domain_lookup` covers only some TLDs on hosting. `rdap.org` answers each
lookup with a redirect to the registry for the domain's TLD, so the list
also has `rdap.verisign.com` (`.com` and `.net`) and
`rdap.publicinterestregistry.org` (`.org`). Reserved names such as the
`.example` fixtures, and TLDs with no RDAP service, get their answer from
`rdap.org` itself. Every other TLD needs its own registry host. IANA's
RDAP bootstrap (`https://data.iana.org/rdap/dns.json`) names 379 of them,
a deploy accepts at most 64 egress hosts, and a `*.` wildcard covers only
one operator's subdomains. A lookup in a TLD that is not covered fails on
hosting, and `domain_lookup` returns `found: false` with a note, which the
skills already read as "age unknown". To cover a TLD, run
`curl -sI https://rdap.org/domain/<domain>` and add the host from the
`location` header to `hosting.egressDomains`.

## Verify

```bash
npm run validate -w agents/vendor-intake
npm test -w agents/vendor-intake
npx agent-sdk tool call kev_search --dir agents/vendor-intake --input '{"vendor":"Fathomsearch"}'
npx agent-sdk tool call epss_scores --dir agents/vendor-intake --input '{"cves":["CVE-2021-44228"]}'
npx agent-sdk tool call lookup_auditor --dir agents/vendor-intake --input '{"name":"Harborview Assurance LLP","evidenceType":"soc2"}'
npx agent-sdk eval --dir agents/vendor-intake   # needs a Cursor credential
```
