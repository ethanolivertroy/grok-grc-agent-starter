# Third-Party Risk Monitor

Ongoing third-party risk for the fictional Meridian Software: which vendors
are due for reassessment, which registered vendors now appear in the CISA
Known Exploited Vulnerabilities catalog, and which integrations a scan found
that nobody registered.

What it shows:

- monitoring as a separate agent from intake: point-in-time assessment and
  continuous watch have different tools, different writes, and different
  cadences
- a deterministic join in code (`bot/lib/reconcile.ts`) between a scan
  and the registry, with the interpretation ("a question, not a finding")
  left to the skill
- the same public KEV feed the intake agent uses, applied across the whole
  registry with a date window
- a narrow write (`update_vendor_status`) that can move status and dates
  but never ratings, gated on approval

## Run

```bash
npm install            # from the repo root
npx agent-sdk serve --dir agents/tprm-monitor --dev
# playground: http://127.0.0.1:3000/tprm-monitor/playground
```

Try: `Run the weekly TPRM digest.` The fixture has one overdue vendor, one
due soon, two unregistered integrations, and one retired vendor.

## Tools

| Tool | Effect | Does |
| --- | --- | --- |
| `list_vendors` | read | Registry rows with filters |
| `reassessments_due` | read | Overdue and due-soon vendors against profile.asOf, or today when asOf is omitted |
| `kev_watch` | read, live | New KEV entries in a window matched to registered vendors |
| `reconcile_integrations` | read | Scan vs registry: unregistered, not detected, retired but detected |
| `update_vendor_status` | write, approval | Status, next reassessment, dated note |

## Skills

`weekly-digest`, `reconcile-integrations`, `reassessment`.

## Adapt it

- Replace `company/vendors/detected-integrations.json` with the output of
  your own dependency and infrastructure scan, or add a tool that runs it.
- Add `bot/schedules/weekly-digest.ts` to post the digest to Slack on a
  cron; it can call the same tools with `callTool` and post the result
  without a model turn.
- Replace `bot/lib/registry.ts` with your TPRM platform's API.

## Verify

```bash
npm run validate -w agents/tprm-monitor
npm test -w agents/tprm-monitor
npx agent-sdk tool call reconcile_integrations --dir agents/tprm-monitor --input '{}'
npx agent-sdk tool call kev_watch --dir agents/tprm-monitor --input '{"sinceDays":60}'
npx agent-sdk eval --dir agents/tprm-monitor   # needs a Cursor credential
```
