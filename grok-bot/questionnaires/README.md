# Security Questionnaires Bot (Grok Bot Template)

Grok Bot template for answering customer security questionnaires and ad-hoc security questions strictly from an approved knowledge base. Once an answer is signed off into the KB, the bot answers matching internal Q&A threads directly verbatim while keeping missing answers, new drafts, and outbound customer emails behind human review.

[![Security Questionnaires Bot: Add to Grok Bot](template-card.svg)](https://x.ai/bot/oLdIX1ZstlPm23zFQy7FE)

- **One-click template postcard:** [https://x.ai/bot/oLdIX1ZstlPm23zFQy7FE](https://x.ai/bot/oLdIX1ZstlPm23zFQy7FE)
- **Launch directly in Grok Bot:** [https://cursor.com/grok-bot/link/v1/bot-template?id=oLdIX1ZstlPm23zFQy7FE&open=1](https://cursor.com/grok-bot/link/v1/bot-template?id=oLdIX1ZstlPm23zFQy7FE&open=1)

## Option 2: Point your main Grok Bot at `recipe.json` (durable fallback)

Even if the share link above is ever retired or disabled, the complete bot definition lives in [`recipe.json`](recipe.json) (formal schema in [`recipe.schema.json`](recipe.schema.json)). Open your main Grok Bot and paste:

```text
Create a new Grok Bot from https://raw.githubusercontent.com/ethanolivertroy/grok-grc-agent-starter/main/grok-bot/questionnaires/recipe.json using its profile, standing rules (memory), skills, and routines (schema in recipe.schema.json). Then load https://raw.githubusercontent.com/ethanolivertroy/grok-grc-agent-starter/main/grok-bot/questionnaires/demo-approved-answers.md so we can test it.
```

## Files

- [`template-card.svg`](template-card.svg): clickable template preview card linked to the live public Grok Bot template
- [`recipe.json`](recipe.json): exact Grok Bot template recipe (`profile`, `memory`, `skills`, `routines`, `gettingStarted`)
- [`recipe.schema.json`](recipe.schema.json): JSON Schema (Draft 2020-12) defining the Grok Bot template recipe format
- [`instructions.md`](instructions.md): copy-paste standing rules for manual setup
- [`demo-approved-answers.md`](demo-approved-answers.md): five fictional Meridian Software KB entries for a 15-minute live build-along (omits SCIM and uptime SLA % so you can test the refusal rules)

## 15-minute build-along

1. **Create the bot:** open Grok Bot, create a new bot (for example, `Questionnaires Demo`), paste [`instructions.md`](instructions.md) as its standing rules, and confirm with `What are your rules?`.
2. **Give it truth:** upload [`demo-approved-answers.md`](demo-approved-answers.md) (or connect your real Notion KB or repo) and test three prompts:
   - Covered: `Acme Bank asks: do you encrypt data at rest?` -> should quote `ENC-001` verbatim.
   - Missing topic: `Do you support SCIM provisioning?` -> should state what is missing and who should own it.
   - Number trap: `What is your uptime SLA percentage?` -> should refuse to invent a percentage.
3. **Add one routine:** ask the bot in plain English to create a weekday 9 AM routine that reviews open tracker items, lists missing KB entries with owners, drafts a follow-up note without sending, and replies with one line when nothing changed.

## Comparing with Agent SDK

When a workflow needs deterministic TypeScript scoring, unit tests, and platform-checked write approval gates in CI, compare this template with [`agents/vendor-intake/`](../../agents/vendor-intake/README.md) and [`agents/tprm-monitor/`](../../agents/tprm-monitor/README.md).
