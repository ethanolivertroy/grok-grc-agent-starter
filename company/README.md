# Fictional Company Fixtures (Meridian Software)

Both TPRM Agent SDK agents read from this folder so you can run tests and local demos without real vendor data or API credentials.

- `profile.json`: company profile and pinned `asOf` date so date-dependent tests stay repeatable.
- `policies/vendor-security-policy.md`: policy weights, floors, and reassessment rules encoded in `agents/vendor-intake/bot/lib/risk-score.ts`.
- `vendors/registry.json`: fictional vendor registry rows.
- `vendors/auditors.json`: fictional trusted/conditional/not-reputable auditor registry checked by `lookup_auditor`.
- `vendors/detected-integrations.json`: sample integration scan used by `tprm-monitor` to spot shadow SaaS.

To adapt this repo for your organization, replace these files with your own policy and registries (or set `GRC_DEMO_COMPANY_DIR` to point outside the repo). Local writes land in gitignored `*.local.json` overlay files and `vendors/assessments/*.md`.
