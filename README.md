# Grok GRC Agent Starter: Grok Bot + Agent SDK

Two working agent templates (Grok Bot + Agent SDK) for compliance and security teams:

1. **Security Questionnaires (`grok-bot/questionnaires/`)** built with **Grok Bot**: answer recurring internal Q&A threads verbatim from one approved knowledge base, log missing or stale answers for human sign-off, and keep outbound customer emails behind draft cards.
2. **Third-Party Risk Management (`agents/vendor-intake/` + `agents/tprm-monitor/`)** built with **Agent SDK (`@grok/agent-sdk`)**: gather cited vendor facts across tools, run a deterministic TypeScript 0 to 100 risk score with a trusted auditor registry and live CISA KEV/EPSS feeds, monitor ongoing changes after signing, and require platform-checked human approval on every write.

Every test runs locally against fictional company fixtures (`company/`, Meridian Software) with zero API keys required.

## One-click Grok Bot template (Security Questionnaires)

[![Security Questionnaires Bot: Add to Grok Bot](grok-bot/questionnaires/template-card.svg)](https://x.ai/bot/oLdIX1ZstlPm23zFQy7FE)

[Open public template postcard](https://x.ai/bot/oLdIX1ZstlPm23zFQy7FE) · [Launch directly in Grok Bot](https://cursor.com/grok-bot/link/v1/bot-template?id=oLdIX1ZstlPm23zFQy7FE&open=1) · [Inspect recipe.json](grok-bot/questionnaires/recipe.json) · [JSON Schema](grok-bot/questionnaires/recipe.schema.json) · [Manual build-along](grok-bot/questionnaires/README.md)

**Prefer to build directly from the repo (works even if the share link is ever retired)?** Point your main Grok Bot at `recipe.json`:

```text
Create a new Grok Bot called "Security Questionnaires Bot" using the profile, standing rules (memory), skills, and routines in https://raw.githubusercontent.com/ethanolivertroy/grok-grc-agent-starter/main/grok-bot/questionnaires/recipe.json (schema in recipe.schema.json). Then load demo-approved-answers.md as my test knowledge base.
```

## Repository layout

| Path | What it contains |
| --- | --- |
| `grok-bot/questionnaires/` | Published Grok Bot template card (`template-card.svg`), portable recipe (`recipe.json`), JSON Schema (`recipe.schema.json`), standing rules (`instructions.md`), and sample approved KB (`demo-approved-answers.md`) |
| `agents/vendor-intake/` | Agent SDK point-in-time TPRM intake agent: 30-day dedup, domain/KEV/EPSS lookups, `lookup_auditor`, deterministic `compute_risk_score`, and human-approved `record_assessment` |
| `agents/tprm-monitor/` | Agent SDK continuous TPRM monitor: overdue reassessments, CISA KEV watch on registered vendors, shadow SaaS integration reconciliation, and human-approved `update_vendor_status` |
| `company/` | Fictional Meridian Software vendor security policy, vendor registry, auditor registry, and scan fixtures |
| `tests/` | Real Agent SDK server integration tests (`ScriptedRunner`) proving human approval gates and direct-call bypass refusals |
| `scripts/safety-sweep.mjs` | Pre-publish scanner blocking secrets, private links, and non-public npm lockfile registries |

## Quick start (Node 22.13+)

```bash
npm install
npm run safety-sweep
npm run validate
npm run check
npm test
```

All unit, server approval-gate, and DLP tests pass with zero credentials.

To boot the local Agent SDK playground for `vendor-intake` and `tprm-monitor`:

```bash
npm run dev
```

Live model turns in the playground require a Cursor credential (`CURSOR_API_KEY`, `CURSOR_SERVICE_ACCOUNT_KEY`, or `agent-sdk login`).

## Setting up the Questionnaires Grok Bot

Three ways to create your bot, all backed by the same `grok-bot/questionnaires/recipe.json`:

1. **One-click template:** click the **Add to Grok Bot** card above (or open [https://x.ai/bot/oLdIX1ZstlPm23zFQy7FE](https://x.ai/bot/oLdIX1ZstlPm23zFQy7FE)).
2. **Point your main Grok Bot at the schema + recipe:** paste the prompt above so your main Grok Bot reads `recipe.json` (validated against `recipe.schema.json`) and creates the bot for you. This works permanently even if the share link is ever removed.
3. **15-minute manual build-along:** follow `grok-bot/questionnaires/README.md`, paste `instructions.md`, and upload `demo-approved-answers.md` to test verbatim answering and gap abstention.

## How the TPRM risk engine works

`agents/vendor-intake/bot/lib/risk-score.ts` encodes the vendor security policy in TypeScript so the same evidence always produces the same rating:

1. **Inherent risk:** data classification, access depth, and AI/subprocessor exposure (Tier 1 or confidential data floored at 67+).
2. **Threat signals & gaps:** CISA KEV matches, breaches within 3 years, high EPSS scores, and AI vendors without confirmed Zero Data Retention (ZDR).
3. **Verified controls & auditor check:** `lookup_auditor` vets the signing CPA firm or ISO certification body before crediting SOC 2 or ISO 27001 reports; unknown auditors receive half credit with no band lowering, and not-reputable firms receive zero credit plus a HIGH floor.
4. **Residual score & cadence:** 0 to 100 band (`LOW` 0-33, `MEDIUM` 34-66, `HIGH` 67-100), maximum one-band lowering, required provenance on every factor, and automatic 12- or 24-month reassessment dates.

Every write tool (`record_assessment` and `update_vendor_status`) sets `needsApproval: true`, records `ctx.approvedBy` from platform authentication, and refuses direct CLI, HTTP, `handle.callTool`, and MCP `call_tool` calls without an approver.

## License

MIT. See `LICENSE`.
