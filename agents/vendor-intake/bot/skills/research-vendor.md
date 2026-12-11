---
description: Use after parse-intake for a vendor not recently assessed. What to establish about the company, its security posture, incidents, privacy, and AI practices, and how to record what you could not find.
---

# Research the vendor

Establish, from the intake, the registry, `domain_lookup`, and any research
tools available in this deployment. Mark anything you cannot establish as
`Not found`. Never fill a gap with a plausible guess.

1. **Company overview**: product, headquarters, founded, size, whether the
   website domain matches the contact email domain. `domain_lookup` on the
   website domain gives registration age when the registry publishes it;
   `found: false` means age unknown, not suspicious.
2. **Security and compliance evidence**: SOC 2 Type I or II, ISO 27001,
   ISO 42001, HIPAA, PCI DSS, FedRAMP, penetration test summaries, bug
   bounty or disclosure program, a trust center and whether it is gated.
   Evidence ranking, strongest first: a document you reviewed, a public
   certificate or trust center page, a claim on the vendor's website, a
   search snippet.
3. **Incidents**: breaches, regulatory actions, and every `CVE-YYYY-NNNN`
   you encounter. Keep the CVE list; `kev-epss` runs next.
4. **Privacy**: retention, subprocessors, data residency, encryption, DPA
   availability.
5. **AI**: only if the vendor provides AI or ML. Is customer data used for
   training, is zero data retention available, are secondary uses limited
   by contract.

When this deployment has no web research tool, say so once in the
assessment ("Research limited to intake, registry, and domain
registration data") and rate from what you have. The `rate-vendor` rules
already treat missing evidence conservatively.

Never contact the vendor, fill in a vendor form, or accept an NDA. If a
trust center is gated, record the URL and "Access gated; human to request"
and continue.
