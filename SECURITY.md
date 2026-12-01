# Security Policy

## Report a vulnerability

Report suspected vulnerabilities privately to the maintainers of the canonical Source Kit repository. Sign in to GitHub and select **Report a vulnerability** on the repository's **Security → Advisories** page. If the private reporting form is unavailable, use a link in the repository owner's public **Contact** section to request a private reporting channel before sharing security details. [Private report form](https://github.com/vincentlow02/portfolio-ai-source-kit/security/advisories/new) · [Repository owner contact](https://github.com/vincentlow02#contact)

Include the affected version or full commit SHA, the installation type (Hosted or native), the affected feature, the observed impact, and steps to reproduce in an installation you control. Use synthetic data and redact credentials, private URLs, and visitor information from logs or screenshots. Keep the report and reproduction details out of public issues, pull requests and discussions while the issue is being investigated.

Maintainers review the report in private, ask for clarification if needed, and coordinate fixes and disclosure through the report. If a deployment credential is exposed, revoke or rotate it with the provider immediately. Restrict access to affected data and preserve only the evidence needed for review.

## Operate an installation securely

See the [deployment security guide](docs/security.md) for runtime credential isolation, public request limits, shared quota, database upgrades, and privacy and retention settings for optional Question Logging.
