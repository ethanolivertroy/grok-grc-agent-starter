---
description: Use when asked about a scan result, new or unregistered integrations, or whether the registry matches what is deployed.
---

# Reconcile integrations against the registry

Call `reconcile_integrations`. Report:

- **Unregistered**: detected vendors with no registry row. For each, the
  signals the scan saw (package names, environment variable prefixes,
  providers) and what they suggest about data access, phrased as a
  hypothesis ("an APM SDK likely receives application telemetry"). Each
  one needs a vendor intake; do not guess a tier or a rating.
- **Retired but still detected**: a finding. The offboarding was not
  complete or the scan is stale. Ask which.
- **Active but not detected**: a question, not a finding. The scan covers
  code and infrastructure; a vendor used only through a browser (an HRIS,
  a wiki) will not appear. List them in one line and move on.
- **Matched**: count only, unless asked.

Signals are evidence of use. They do not tell you what data flows to the
vendor; the intake does. Never reduce a vendor's tier because the scan
saw only a small integration.

When a human asks to record an outcome (for example, marking a retired
vendor's offboarding as incomplete), open `reassessment`.
