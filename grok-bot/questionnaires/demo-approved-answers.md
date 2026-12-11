# Demo Approved Answers (Meridian Software — Fictional)

Upload this file during the 15-minute live build-along to test verbatim KB answers and refusal on uncovered questions.

> All entries below are fictional demo data for **Meridian Software** (`meridian.example`). Replace them with your organization's approved answers before real use.

---

## ENC-001: Encryption at rest

- **Question:** Do you encrypt customer data at rest?
- **Short:** Yes.
- **Long:** Customer data stored in Meridian Software's production databases and object storage is encrypted at rest using AES-256 with provider-managed keys rotated annually.
- **Approver:** Security Engineering
- **Verified:** 2026-09-14
- **Status:** Approved

---

## ENC-002: Encryption in transit

- **Question:** Do you encrypt customer data in transit?
- **Short:** Yes.
- **Long:** All external traffic to Meridian Software services is encrypted in transit using TLS 1.2 or higher. Unencrypted HTTP requests are redirected to HTTPS.
- **Approver:** Security Engineering
- **Verified:** 2026-09-14
- **Status:** Approved

---

## SOC-001: SOC 2 Type II

- **Question:** Do you maintain a SOC 2 Type II report?
- **Short:** Yes.
- **Long:** Meridian Software maintains an annual SOC 2 Type II report covering the Security and Availability Trust Services Criteria. Customers and prospects under NDA may request the current report via our Trust Center at https://trust.meridian.example.
- **Approver:** GRC Lead
- **Verified:** 2026-09-14
- **Status:** Approved

---

## SSO-001: Single Sign-On (SAML)

- **Question:** Do you support Single Sign-On (SSO)?
- **Short:** Yes.
- **Long:** Meridian Software supports SAML 2.0 single sign-on for enterprise workspaces and integrates with major identity providers including Okta, Microsoft Entra ID, and Google Workspace.
- **Approver:** Product Security
- **Verified:** 2026-09-14
- **Status:** Approved

---

## INC-001: Security incident notification

- **Question:** What is your security incident notification timeframe?
- **Short:** Without undue delay and within 72 hours of confirming a breach affecting customer data.
- **Long:** Meridian Software notifies affected customers without undue delay, and no later than 72 hours after confirming a security incident involving unauthorized access to customer personal data, in accordance with our Data Processing Addendum.
- **Approver:** Security & Legal
- **Verified:** 2026-09-14
- **Status:** Approved
