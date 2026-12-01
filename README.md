# Portfolio AI source kit

Add a source-cited chat assistant to the portfolio you already have. The assistant discovers public pages when it builds and answers questions with excerpts and links back to your site. The default setup needs no model API key or database.

## Hosted assistant

You need a published HTTPS portfolio that allows custom scripts and embedded frames. The assistant runs in its own Vercel project. [Supported sources](docs/integration.md#knowledge-sources)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fvincentlow02%2Fportfolio-ai-source-kit&project-name=portfolio-ai-assistant&repository-name=portfolio-ai-assistant&env=PORTFOLIO_SITE_ORIGIN&envDescription=Enter%20your%20public%20HTTPS%20portfolio%20homepage%20address.)

1. **Deploy the assistant.** Select **Deploy with Vercel**, choose your Vercel scope, and create the Git repository when prompted. Enter your portfolio homepage address exactly as it appears in your browser. Include `https://` and any `www` prefix. A trailing `/` is fine. Keep the Next.js preset and the included build settings if you import a copy of the source yourself. [Vercel Hobby setup](docs/integration.md#vercel-hobby-setup)

   | Name | Example value |
   | --- | --- |
   | `PORTFOLIO_SITE_ORIGIN` | `https://portfolio.example.com` |

2. **Review the sources.** After the build finishes, open `/setup` on the assistant's public production domain, for example `https://your-assistant.vercel.app/setup`. Review the indexed pages and click **Test your assistant**. Ask about a fact on a page listed there, then open the cited source. Keyword search and excerpt answers work immediately. [Troubleshoot missing pages](docs/integration.md#hosted-setup)

3. **Connect your portfolio.** Copy the script from `/setup`. Add it before `</body>` or in your website builder's custom code settings, then publish your portfolio. Open it in a private browser window, click **Ask about this portfolio**, and check the same answer and citation. [Public chat request limits](docs/security.md#limit-public-chat-requests)

### Customize and optimize

| If you want to… | Start here |
| --- | --- |
| Match the chat UI to your portfolio | Share `components/portfolio-chat/` and the [UI customization prompt](components/portfolio-chat/UI_CUSTOMIZATION.md) with your coding assistant. |
| Choose which pages to index | Add exclusions, specify an exact list of paths, or use a source manifest. [Source settings](docs/integration.md#knowledge-sources) |
| Refresh after a portfolio update | Publish the edited pages, then redeploy the assistant or connect a Deploy Hook to your publishing workflow. [Automatic refresh](docs/integration.md#automatic-knowledge-refresh) |
| Improve paraphrase and cross-language matching | Set `PORTFOLIO_RETRIEVAL_MODE=hybrid` to use local embeddings alongside keyword search. [Hosting limits and retrieval](docs/integration.md#hosting-limits-and-retrieval) |
| Add generated answers | Connect your own model account and configure its quota. Compare the same questions in excerpts and model mode. [Model setup](#optional-model-replies) |
| Manage public chat traffic | [Configure per-IP limits](docs/security.md#limit-public-chat-requests) and review rule matches before tuning the threshold. |
| Review visitor questions and replies | [Enable private question logging](docs/security.md#optional-hosted-question-logging) in your own Supabase project. |

### Optional model replies

Use a deployment that separates source capture from runtime credentials. On Vercel Hobby, pass provider and quota credentials only to the production runtime using the Vercel CLI workflow. Configure a model quota and a provider-side spending limit before setting `PORTFOLIO_HOSTED_MODEL=1`. [Vercel Hobby model deployment](docs/security.md#vercel-hobby-model-deployment) · [Environment template](.env.example)

The **Model** indicator on `/setup` shows **Off** when generation is disabled, **Not configured** when requested configuration is incomplete or unavailable in the current environment, or **Configured** when the runtime can configure a model. The indicator uses local configuration only. Quota and provider availability still apply when answering a question.

| Provider | Configuration |
| --- | --- |
| Qwen | `PORTFOLIO_AI_PROVIDER=qwen`, `QWEN_API_KEY`, and the regional `QWEN_BASE_URL`. Optionally set `QWEN_MODEL`. |
| OpenAI | `PORTFOLIO_AI_PROVIDER=openai` and `OPENAI_API_KEY`. Optionally set `PORTFOLIO_AI_MODEL`. |
| Vercel AI Gateway | `PORTFOLIO_AI_PROVIDER=gateway` and `AI_GATEWAY_API_KEY`. Choose a model with `PORTFOLIO_AI_MODEL`. |

The [security guide](docs/security.md) explains how to set up Vercel Firewall or Supabase for model quota. Keep a separate per-IP request limit for public traffic. On Hobby, you can use the per-IP rule alongside Supabase model quota. After redeploying, ask a question with a known source and check usage in your provider dashboard. [Request and quota setup](docs/security.md#limit-public-chat-requests)

If your installation already uses Supabase for quota or analytics, apply the database name migration before deploying this version. [Upgrade existing Supabase installations](docs/security.md#upgrade-existing-supabase-quota-and-analytics)

Generated replies send the question and selected public passages to your provider and can incur token charges. The widget keeps the current conversation in browser memory. The assistant returns cited excerpts when generation or quota is unavailable. Set `PORTFOLIO_HOSTED_MODEL=0` and redeploy to use excerpts for every question.

## Install into your Next.js portfolio

For direct access to the React panel and server routes in a Next.js App Router portfolio, replace `OWNER/REPOSITORY` and `PUBLISHED_REF` with the source repository and tested ref listed with your release. If you have a source archive or a local checkout, use the [manual installer](docs/integration.md#install-into-an-existing-host).

```sh
npx -y shadcn@4.23.0 add 'OWNER/REPOSITORY/portfolio-ai#PUBLISHED_REF'
```

Review the file targets before installing. Use `.portfolio-ai/SETUP.md` to connect your layout, approve public sources, and test with mocks. The same [UI customization guide](components/portfolio-chat/UI_CUSTOMIZATION.md) comes with the panel. Node 24, Next 16 and React 19 are the tested baseline. [Registry file targets](registry.json) · [Manual setup and example](docs/integration.md#install-into-an-existing-host) · [Upgrade a customized installation](docs/integration.md#upgrade-a-customized-installation)

## Local development

Develop and review shared code, tests, and documentation in the canonical `vincentlow02/portfolio-ai-source-kit/main` branch. Sync tested changes from that branch into the V2 deployment mirror. [Canonical source kit](https://github.com/vincentlow02/portfolio-ai-source-kit/tree/main)

- [Preview the widget in a local Vite portfolio](docs/integration.md#vite-local-preview)
- [Try Qwen in the local preview](docs/integration.md#preview-qwen-locally)
- [Build the Atlas example and run tests](docs/integration.md#example-and-tests)
- [Code layout and architecture](docs/architecture.md#repository-layout) and [troubleshooting](docs/evaluation.md)

## License

The kit and fictional example are covered by the [MIT license](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for dependencies and model licenses.
