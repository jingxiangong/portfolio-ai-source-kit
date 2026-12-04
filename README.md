# Portfolio AI Source Kit

## What is Portfolio AI?

Add a chat assistant to an existing portfolio. The assistant reads your published pages and gives visitors answers with links to the sources. The Hosted assistant runs in a separate Vercel project and connects to your portfolio with a script.

[Hosted V1.0 release notes and source download](https://github.com/vincentlow02/portfolio-ai-source-kit/releases/tag/v1.2.7)

## Quick Start

### Basic Setup

Use a public HTTPS portfolio that allows custom scripts and embedded frames. This setup starts with Standard Search (Keyword Search) and Content-based Answers (Extractive Answers) with citations. It requires no database or model API key.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fvincentlow02%2Fportfolio-ai-source-kit%2Ftree%2Frelease-v1.2.7&project-name=portfolio-ai-assistant&repository-name=portfolio-ai-assistant&env=PORTFOLIO_SITE_ORIGIN&envDescription=Enter%20your%20final%20public%20HTTPS%20portfolio%20origin%2C%20with%20no%20page%20path.)

1. Select **Deploy with Vercel** to install Hosted V1.0 (`v1.2.7`). Choose your Vercel scope and create the repository when prompted. Set `PORTFOLIO_SITE_ORIGIN` to the final public HTTPS origin, such as `https://www.example.com`. Include `www` if your site redirects there. Omit the page path, port, query and fragment.
2. Open `/setup` on the new assistant's public domain. Review the pages your assistant uses and open the preview. Ask about a fact on one of those pages and open the citation to check it.
3. Follow the website installation instructions on `/setup`. If you see **Add to your website**, open it for instructions for your website platform. Copy the script into your portfolio's custom code or before `</body>`. Publish your portfolio, open it in a private window, and verify the chat and citation.

If your portfolio lives in a subdirectory, such as `https://example.com/portfolio`, set the origin to `https://example.com` and configure `PORTFOLIO_SOURCE_PATHS` with the exact public pages you want indexed, such as `/portfolio,/portfolio/work`. Set both values on the assistant project before building so discovery stays within the approved pages. [Source selection settings](docs/integration.md#knowledge-sources)

For questions about the portfolio owner, optionally set `PORTFOLIO_HOSTED_OWNER_NAME` to the name shown publicly and `PORTFOLIO_HOSTED_PROFILE_PATH` to an approved biography path, such as `/about`. Include the published language versions in your source selection.

### Install into Next.js

For the React panel and server routes in a Next.js App Router portfolio, run the native Registry installer from your app's root. This command uses the `v1.2.7` release tag. To upgrade, use the verified ref for the release you choose. [Release verification](https://github.com/vincentlow02/portfolio-ai-source-kit/actions/workflows/verify.yml?query=branch%3Arelease-v1.2.7)

```sh
npx -y shadcn@4.23.0 add 'vincentlow02/portfolio-ai-source-kit/portfolio-ai#v1.2.7'
```

Review the [file targets](registry.json) before installing. Follow the installed `.portfolio-ai/SETUP.md` to connect your layout, approve public sources, and test with mocks. The tested baseline is Node 24, Next 16, and React 19. [Manual installation and upgrades](docs/integration.md#install-into-an-existing-host) · [Panel customization](components/portfolio-chat/UI_CUSTOMIZATION.md)

<a name="keyword-vs-hybrid-vs-generated-answers"></a>

## Search and answer modes

| Option | What visitors get | What to configure |
| --- | --- | --- |
| **Standard Search** (Keyword Search) | Cited excerpts found by matching words | The Basic default |
| **Enhanced Search** (Hybrid Search) | Cited excerpts found by combining keyword search and local embeddings | Set `PORTFOLIO_RETRIEVAL_MODE=hybrid` and redeploy |
| **AI-generated Answers** (LLM Generation) | A model can synthesize selected passages into a cited reply | Use Advanced Setup with a compatible model and valid shared quota |

Either retrieval mode can supply evidence for generation. Hosted falls back to a cited excerpt when quota denies the call or generation fails and usable evidence exists. [Retrieval and hosting limits](docs/integration.md#hosting-limits-and-retrieval)

## Advanced Setup

Use Advanced Setup to enable AI-generated Answers, Question Saving, or both. Copy the [GitHub Actions workflow](https://github.com/vincentlow02/portfolio-ai-source-kit/blob/v1.2.7/examples/deploy-portfolio-ai-advanced.yml) into your portfolio repository. Set the project IDs, feature flags and credentials once in GitHub Actions, then run a staged deployment and check its own URL before promoting it. The `v1.2.7` workflow deploys the verified Source Kit commit listed in the Advanced installation guide and passes model and database credentials only to the assistant's production runtime.

Follow the [Advanced installation guide](docs/advanced-setup.md) for the required settings, provider setup, database migrations and production cutover.

<a name="automatic-knowledge-refresh"></a>

## Automatic Portfolio Sync (Knowledge Refresh)

Publish your portfolio changes first. The next assistant build captures a fresh snapshot. In automatic discovery, eligible pages added to links or a sitemap can enter the snapshot, and removed pages drop out. Update your path list if you curate sources manually.

- **Basic Setup** can trigger its existing Deploy Hook after a successful portfolio publish. [Deploy Hook instructions](docs/integration.md#automatic-knowledge-refresh)
- **Advanced Setup** can refresh on a production promotion from the configured portfolio project. It reuses your saved GitHub configuration and pinned Source Kit commit. Disable the old Deploy Hook and Git builds for the assistant before handing it over to the Advanced workflow. [Advanced refresh instructions](docs/advanced-setup.md#enable-automatic-refresh)

<a name="optional-question-logging"></a>

## Optional Question Saving (Question Logging)

Question Saving is off by default and works independently of AI-generated Answers. If enabled, the assistant stores accepted questions and replies in your Supabase project. It masks common sensitive patterns, and free-form text can still contain personal information. Restrict access, tell visitors what you collect and for how long, and schedule deletion under your retention policy. [Logging setup and retention](docs/security.md#optional-hosted-question-logging)

## Cost and Security

Basic Setup, including Enhanced Search (Hybrid Search), makes no model API calls and incurs no model API fees. Hosting and builds use Vercel resources. You manage your own Vercel, Supabase, and model provider accounts, plans, costs, and provider-side spending controls.

AI-generated Answers require configured AI Usage & Cost Limits (Shared Quota). The Advanced workflow uses Supabase to reserve estimated budget before a provider call. A reservation can be consumed even when a call fails. Consult your provider dashboard for actual billing, limits and spend. Generation sends the question and selected public passages to your provider. The native Next.js integration also sends recent conversation turns included in the request.

Keep API keys and database credentials in GitHub Secrets and the protected server runtime. Keep them out of Git, public settings, client bundles, logs, and the source capture build. Apply the assistant's per-IP Firewall rule before sharing public chat. [Deployment security and Firewall](docs/security.md) · [Report a vulnerability](SECURITY.md)

## Supported Providers and Limitations

The Advanced workflow supports Qwen via Model Studio, OpenAI, and Vercel AI Gateway. You can choose a compatible model ID for the selected provider. Compatibility varies by model, region and structured-output support. The reference hosted deployment used Qwen `qwen3.7-flash` in JSON object mode. [Provider settings](docs/advanced-setup.md#generated-answers)

Enhanced Search can help with paraphrases and cross-language queries. Retrieval can still miss relevant passages. Embeddings increase build size, and the first Hybrid Search request on a new instance can be slower. Large portfolios may need a curated source list to stay within discovery and hosting limits. Check the indexed page count, cited answers, and cold-start latency before using Enhanced Search publicly. [Source selection and size limits](docs/integration.md#hosting-limits-and-retrieval)

## Troubleshooting

- **Missing or stale sources** Check `/setup` for the path and snapshot time, then confirm the portfolio page is public, directly reachable, and listed in its sitemap or linked from your site. Publish first and rebuild the assistant. [Source troubleshooting](docs/integration.md#hosted-setup)
- **The widget does not open** Check the exact portfolio origin and that the site allows scripts and frames from the assistant's domain. [Embed troubleshooting](docs/integration.md#hosted-setup)
- If your assistant is set up for AI-generated answers and returns excerpts, verify the key, quota, and provider with a controlled request. On deployments with the **AI-generated Answers** setup page, follow its link from `/setup` to check the configured model. [Diagnose model fallback](docs/evaluation.md#verify-optional-model-replies)

[Integration and local development](docs/integration.md) · [Architecture](docs/architecture.md) · [Evaluation and tests](docs/evaluation.md)

## License

The kit and fictional example are available under the [MIT License](LICENSE). The license provides the software as is, without warranty, and sets limits on liability subject to applicable law. [Third-party notices](THIRD_PARTY_NOTICES.md)
