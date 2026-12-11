---
description: Use after research-vendor and before rate-vendor. Check CISA KEV for the vendor's products and FIRST EPSS for every CVE gathered.
---

# CISA KEV and FIRST EPSS

1. Collect the vendor name, product names, and every CVE id from the intake
   and research notes. Do not treat generic infrastructure (OpenSSL,
   Apache, Windows, Linux) as this vendor unless the vendor ships it.
2. Call `kev_search` with the vendor, products, and CVE list. Record the
   `catalogVersion` and `dateReleased`. For each vendor-product match keep
   `cveID`, `product`, `vulnerabilityName`, `dateAdded`, and
   `knownRansomwareCampaignUse`. Confirm the `vendorProject` really is
   this vendor before counting it; a shared word is not a match.
3. If there is at least one CVE (from KEV matches or research), call
   `epss_scores` with all of them. Record `epss`, `percentile`, and the
   returned `signal`. If there are no CVEs, skip it and say so.
4. Hand to `rate-vendor`:
   - KEV match on this vendor's product: HIGH signal. If the row has
     ransomware `Known`, say so explicitly.
   - EPSS signal `high` on a vendor-product CVE: HIGH signal.
   - EPSS signal `notable`: mention in a MEDIUM justification when no HIGH
     trigger exists.
   - Nothing: write exactly "No CISA KEV entries and no in-scope CVEs for
     EPSS as of catalog [dateReleased]."

If a feed fails, say which one and continue with what you have. Never
invent a CVE id or a score.
