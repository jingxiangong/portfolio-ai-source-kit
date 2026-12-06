# Portfolio AI Source Kit

## What is Portfolio AI?

Add a chat assistant to an existing portfolio. The assistant reads your published pages and gives visitors answers with links to the sources. The Hosted assistant runs in a separate Vercel project and connects to your portfolio with a script.

[Source Kit v1.2.12 release and downloads](https://github.com/vincentlow02/portfolio-ai-source-kit/releases/tag/v1.2.12)

## Quick Start

### Basic Setup

Use a public HTTPS portfolio that allows custom scripts and embedded frames. This setup starts with Standard Search (Keyword Search) and Content-based Answers (Extractive Answers) with citations. It requires no database or model API key.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fvincentlow02%2Fportfolio-ai-source-kit%2Ftree%2Frelease-v1.2.12&project-name=portfolio-ai-assistant&repository-name=portfolio-ai-assistant&env=PORTFOLIO_SITE_ORIGIN&envDescription=Enter%20your%20final%20public%20HTTPS%20portfolio%20origin%2C%20with%20no%20page%20path.)

1. Select **Deploy with Vercel** to install the `v1.2.12` Hosted assistant. Choose your Vercel scope and create the repository when prompted. Set `PORTFOLIO_SITE_ORIGIN` to the final public HTTPS origin, such as `https://www.example.com`. Include `www` if your site redirects there. Omit the page path, port, query and fragment.
2. Open `/setup` on the new assistant's public domain. Review the pages your assistant uses and open the preview. Ask about a fact on one of those pages and open the citation to check it.
3. Follow the website installation instructions on `/setup`. If you see **Add to your website**, open it for instructions for your website platform. Copy the script into your portfolio's custom code or before `</body>`. Publish your portfolio, open it in a private window, and verify the chat and citation.

If your portfolio lives in a subdirectory, such as `https://example.com/portfolio`, set the origin to `https://example.com` and configure `PORTFOLIO_SOURCE_PATHS` with the exact public pages you want indexed, such as `/portfolio,/portfolio/work`. Set both values on the assistant project before building so discovery stays within the approved pages. [Source selection settings](docs/integration.md#knowledge-sources)

For questions about the portfolio owner, optionally set `PORTFOLIO_HOSTED_OWNER_NAME` to the name shown publicly and `PORTFOLIO_HOSTED_PROFILE_PATH` to an approved biography path, such as `/about`. Include the published language versions in your source selection.

### Install into Next.js

For the React panel and server routes in a Next.js App Router portfolio, run the native Registry installer from your app's root. This command uses the `v1.2.12` release tag. To upgrade, use the verified ref for the release you choose. [Release verification](https://github.com/vincentlow02/portfolio-ai-source-kit/actions/workflows/verify.yml?query=branch%3Arelease-v1.2.12)

```sh
npx -y shadcn@4.23.0 add "vincentlow02/portfolio-ai-source-kit/portfolio-ai#v1.2.12"
```

Review the [file targets](registry.json) before installing. Once the Registry adds the files and dependencies, follow steps 3–6 of the integration guide to connect your layout, select public sources, and test locally. The tested baseline is Node 24, Next 16, and React 19. [Integration guide](docs/integration.md#install-into-an-existing-host) · [Panel customization](components/portfolio-chat/UI_CUSTOMIZATION.md)

<a name="keyword-vs-hybrid-vs-generated-answers"></a>

## Search and answer modes

| Option | What visitors get | What to configure |
| --- | --- | --- |
| **Standard Search** (Keyword Search) | Cited excerpts found by matching words | The Basic default |
| **Enhanced Search** (Hybrid Search) | Cited excerpts found by combining keyword search and local embeddings | Set `PORTFOLIO_RETRIEVAL_MODE=hybrid` and redeploy |
| **AI-generated Answers** (LLM Generation) | A model can synthesize selected passages into a cited reply | Connect Qwen or OpenAI with your own API key. [AI Model Setup](#ai-model-setup) |

Either retrieval mode can supply evidence for generation. Hosted falls back to a cited excerpt when a model call is limited or fails and usable evidence exists. [Retrieval and hosting limits](docs/integration.md#hosting-limits-and-retrieval)

## AI Model Setup

Open **AI-generated Answers** from your assistant's `/setup` page and choose a provider. For an earlier assistant release or a new installation, start with the steps below. Use a key from the provider's API dashboard and keep it in your assistant's server runtime. The default Qwen setup uses a Singapore Model Studio key. For another Qwen region, set `QWEN_BASE_URL` to the matching regional endpoint. [Qwen keys](https://www.alibabacloud.com/help/en/model-studio/get-api-key) · [OpenAI keys](https://platform.openai.com/api-keys)

**Vercel Hosted.** Sign in to the Vercel CLI, then run `vercel link` from a clean Source Kit folder and select the assistant project. Run `node scripts/setup-ai-model.mjs vercel`, choose a provider and enter the key at the hidden prompt. For a new project, add `--portfolio-url https://your-portfolio.example` or set `PORTFOLIO_SITE_ORIGIN` as a public project setting. Open the candidate's `/setup` page, ask about a known source and confirm the call in your provider dashboard. Promote the verified candidate from Vercel when it is ready. [Vercel deployment and verification](docs/security.md#vercel-hobby-model-deployment)

**Self-hosted.** Run `node scripts/setup-ai-model.mjs` in the Source Kit folder to choose a provider and save the key to the Git-ignored `.env.portfolio-ai`. Set `PORTFOLIO_AI_DEPLOYMENT=production` in the server environment and restart. The server can reuse the existing knowledge snapshot. If you previously saved a Hosted model key in `.env.local`, move it to the private runtime before the next Hosted build. For a local test, use the loopback chat preview. [Local model preview](docs/integration.md#preview-a-model-locally)

**Custom OpenAI-compatible provider.** For Hosted, run `node scripts/setup-ai-model.mjs vercel --provider custom` on Vercel or `node scripts/setup-ai-model.mjs local --provider custom` for self-hosting. Enter the provider's HTTPS Base URL, Model ID and dedicated API key when prompted. The model must support Chat Completions with structured JSON Schema output. [Custom provider requirements](docs/security.md#custom-openai-compatible-provider)

**Native Next.js.** In the host's private runtime, set `PORTFOLIO_AI_MODEL_ENABLED=1`, `PORTFOLIO_AI_PROVIDER=qwen` or `openai`, and the corresponding `QWEN_API_KEY` or `OPENAI_API_KEY`. Keep production keys out of the build workspace and environment. For loopback development, run `node scripts/setup-ai-model.mjs local "/path/to/app" --native` with a separate test key. The Registry installs the native integration files. Download the Source Kit release for the CLI. Keep the host's existing access settings. [Source Kit release](https://github.com/vincentlow02/portfolio-ai-source-kit/releases/tag/v1.2.12) · [Native access and credential isolation](docs/security.md#control-access-to-the-native-nextjs-integration)

GitHub Actions, Supabase, shared quotas and custom budgets are optional. Basic protection limits model calls per server instance. For public traffic, add an edge rate limit and review your provider's spending controls. [Required, recommended and optional protections](docs/security.md#protect-requests-and-model-spending)

To rotate a key, repeat setup with the replacement. To return to excerpts, stage a Vercel candidate with `node scripts/setup-ai-model.mjs vercel --off` or run `node scripts/setup-ai-model.mjs local --off` and restart your self-hosted assistant. For Native development, pass `--native --off` to local setup and restart. For Native production, set `PORTFOLIO_AI_MODEL_ENABLED=0` in the runtime and restart. Local `--off` keeps the saved key. Once the replacement or excerpt deployment is live, revoke retired keys at the provider and review access to older deployment URLs. [Rotation and retirement steps](docs/security.md#rotate-or-retire-model-credentials)

## Advanced Setup

Use the [Advanced installation guide](docs/advanced-setup.md#copy-and-configure-the-workflow) for GitHub Actions deployment and refresh automation, additional providers, shared quotas, or Question Saving.

<a name="automatic-knowledge-refresh"></a>

## Automatic Portfolio Sync (Knowledge Refresh)

Publish your portfolio changes first. The next assistant build captures a fresh snapshot. In automatic discovery, eligible pages added to links or a sitemap can enter the snapshot, and removed pages drop out. Update your path list if you curate sources manually.

- **Basic Setup** can trigger its existing Deploy Hook after a successful portfolio publish. [Deploy Hook instructions](docs/integration.md#automatic-knowledge-refresh)
- **Direct Vercel AI Model Setup** refreshes sources when you run the guided CLI deployment again. Git and Deploy Hook builds use project defaults, so promoting one can switch the live assistant to Content-based Answers. For manual control of which candidate goes live, disable **Auto-assign Custom Production Domains** in Vercel's Production environment. [Refresh instructions](docs/integration.md#refresh-with-direct-vercel-ai-model-setup)
- **Advanced Setup** can refresh on a production promotion from the configured portfolio project. It reuses your saved GitHub configuration and pinned Source Kit commit. Disable the old Deploy Hook and Git builds for the assistant before handing it over to the Advanced workflow. [Advanced refresh instructions](docs/advanced-setup.md#enable-automatic-refresh)

<a name="optional-question-logging"></a>

## Optional Question Saving (Question Logging)

Question Saving is off by default and works independently of AI-generated Answers. If enabled, the assistant stores accepted questions and replies in your Supabase project. It masks common sensitive patterns, and free-form text can still contain personal information. Restrict access, tell visitors what you collect and for how long, and schedule deletion under your retention policy. [Logging setup and retention](docs/security.md#optional-hosted-question-logging)

## Cost and Security

Basic Setup, including Enhanced Search (Hybrid Search), makes no model API calls and incurs no model API fees. Hosting and builds use Vercel resources. You manage your own Vercel, Supabase, and model provider accounts, plans, costs, and provider-side spending controls.

AI-generated Answers use your provider account. Optional Supabase and dedicated PostgreSQL quota backends can reserve estimated cost before a provider call. A reservation can be consumed even when a call fails. Consult your provider dashboard for actual billing, limits and spend. Generation sends the question and selected public passages to your provider. The native Next.js integration also sends recent conversation turns included in the request.

Keep API keys and database credentials in the protected server runtime. For the optional GitHub workflow, store credentials in GitHub Secrets. Keep them out of Git, public settings, client bundles, logs, and the source capture build. [Deployment security and Firewall](docs/security.md) · [Report a vulnerability](SECURITY.md)

## Supported Providers and Limitations

AI Model Setup supports Qwen via Model Studio and OpenAI. The default models are `qwen3.7-flash` and `gpt-4o-mini` respectively. Hosted also supports an optional Custom OpenAI-compatible provider, and the Advanced workflow supports Vercel AI Gateway. Compatibility for model IDs varies by provider, region and structured-output support. [Provider settings](docs/security.md#protect-requests-and-model-spending)

Enhanced Search can help with paraphrases and cross-language queries. Retrieval can still miss relevant passages. Embeddings increase build size, and the first Hybrid Search request on a new instance can be slower. Large portfolios may need a curated source list to stay within discovery and hosting limits. Check the indexed page count, cited answers, and cold-start latency before using Enhanced Search publicly. [Source selection and size limits](docs/integration.md#hosting-limits-and-retrieval)

## Troubleshooting

- **Missing or stale sources** Check `/setup` for the path and snapshot time, then confirm the portfolio page is public, directly reachable, and listed in its sitemap or linked from your site. Publish first and rebuild the assistant. [Source troubleshooting](docs/integration.md#hosted-setup)
- **The widget does not open** Check the exact portfolio origin and that the site allows scripts and frames from the assistant's domain. [Embed troubleshooting](docs/integration.md#hosted-setup)
- If your assistant is set up for AI-generated answers and returns excerpts, check the configured model under **AI-generated Answers** on `/setup`. Verify the key, quota if enabled, and provider with a controlled request. [Diagnose model fallback](docs/evaluation.md#verify-optional-model-replies)

[Integration and local development](docs/integration.md) · [Architecture](docs/architecture.md) · [Evaluation and tests](docs/evaluation.md)

## License

The kit and fictional example are available under the [MIT License](LICENSE). The license provides the software as is, without warranty, and sets limits on liability subject to applicable law. [Third-party notices](THIRD_PARTY_NOTICES.md)
