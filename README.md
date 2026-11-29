# Portfolio AI source kit

Add a source-cited chat assistant to the portfolio you already have. You deploy the assistant in your own account, choose which public pages it reads, and add one script to your site. The starter setup answers with excerpts from a private knowledge snapshot and needs no model API key or database.

## Hosted assistant

Use your existing public HTTPS portfolio. Your site needs to allow a custom script and a cross-origin iframe. The assistant runs in a separate Vercel project, so your portfolio can use any framework that meets these requirements. [Supported sources](docs/integration.md#knowledge-sources)

1. **Choose your pages.** Open your homepage and one public project page in a private browser window. Confirm that both direct URLs open and show the text you want the assistant to use. Write down the paths, such as `/` and `/work/trail-map`. If you need help finding pages, use [source discovery](docs/integration.md#knowledge-sources) to review candidate pages and skipped paths.

2. **Configure and deploy the assistant.** Import the release commit into your own GitHub repository, then connect it to a separate Vercel project in your account. Use the Next.js preset, Node.js 24 and the provided build command. Set these variables on the **assistant** project. Enter your portfolio's HTTPS origin without a path or trailing slash, and use the paths you approved.

   ```dotenv
   PORTFOLIO_SITE_ORIGIN=https://portfolio.example.com
   PORTFOLIO_SOURCE_PATHS=/,/work/trail-map
   PORTFOLIO_RETRIEVAL_MODE=keyword
   PORTFOLIO_HOSTED_MODEL=0
   ```

   This preset uses keyword search and cited excerpts. The build skips the embedding model download. Deploy, verify that the build log lists the approved pages and their indexed passages, and configure per-IP request limits before exposing the chat publicly. [Vercel Hobby setup](docs/integration.md#vercel-hobby-setup) · [Request limits](docs/security.md#limit-public-chat-requests)

3. **Embed it on your portfolio.** Replace the example URL below with your assistant's public deployment URL. Add the script before `</body>` or in your site's custom code settings, then publish the portfolio.

   ```html
   <script src="https://your-assistant.example.com/embed.js" referrerpolicy="strict-origin" defer></script>
   ```

4. **Verify the first answer.** Open your portfolio and click **Ask about this portfolio**. Ask about a fact on an approved project page, expand **Sources**, and check the cited passage. Try a visitor’s wording for the same fact, then ask about an unpublished fact. The latter should return insufficient information. If paraphrases or questions in other languages often miss an available fact, try `hybrid` retrieval with the same questions. Both modes support excerpts without a model API key.

### Customize and optimize

| If you want to… | Start here |
| --- | --- |
| Match the chat UI to your portfolio | Share `components/portfolio-chat/` and the [UI customization prompt](components/portfolio-chat/UI_CUSTOMIZATION.md) with your coding assistant. |
| Fix missing, outdated, or incorrect sources | Edit the published pages or approved paths, rebuild the assistant, and check the citation for the same question. [Maintain your sources](docs/integration.md#customize-your-knowledge-base) · [Automatic refresh](docs/integration.md#automatic-knowledge-refresh) |
| Keep a large portfolio practical to deploy | Start with your key pages and expand after checking build time and indexed passage count. Keyword mode is available for hosts with tighter resource limits. [Hosting limits and retrieval](docs/integration.md#hosting-limits-and-retrieval) |
| Add generated answers | Connect your own model account and configure its quota. Compare the same questions in excerpts and model mode. [Model setup](#optional-model-replies) |
| Manage public chat traffic | [Configure per-IP limits](docs/security.md#limit-public-chat-requests) and review rule matches before tuning the threshold. |
| Review visitor questions and replies | [Enable private question logging](docs/security.md#optional-hosted-question-logging) in your own Supabase project. |

### Optional model replies

Use a deployment that separates source capture from runtime credentials. Choose a provider in your production assistant's server environment. Configure a model quota and a provider-side spending limit before setting `PORTFOLIO_HOSTED_MODEL=1`. [Credential isolation](docs/security.md#isolate-builds-and-runtime-credentials) · [Environment template](.env.example)

| Provider | Configuration |
| --- | --- |
| Qwen | `PORTFOLIO_AI_PROVIDER=qwen`, `QWEN_API_KEY`, and the regional `QWEN_BASE_URL`. Optionally set `QWEN_MODEL`. |
| OpenAI | `PORTFOLIO_AI_PROVIDER=openai` and `OPENAI_API_KEY`. Optionally set `PORTFOLIO_AI_MODEL`. |
| Vercel AI Gateway | `PORTFOLIO_AI_PROVIDER=gateway` and `AI_GATEWAY_API_KEY`. Choose a model with `PORTFOLIO_AI_MODEL`. |

The [security guide](docs/security.md) explains how to set up Vercel Firewall or Supabase for model quota. Keep a separate per-IP request limit for public traffic. On Hobby, you can use the per-IP rule alongside Supabase model quota. After redeploying, ask a question with a known source and check usage in your provider dashboard. [Request and quota setup](docs/security.md#limit-public-chat-requests)

Generated replies send the question and selected public passages to your provider and can incur token charges. The widget keeps the question text in the current interaction by default. The assistant returns cited excerpts when generation or quota is unavailable. Set `PORTFOLIO_HOSTED_MODEL=0` and redeploy to use excerpts for every question.

## Install into your Next.js portfolio

For direct access to the React panel and server routes in a Next.js App Router portfolio, replace `OWNER/REPOSITORY` and `PUBLISHED_REF` with the source repository and tested ref listed with your release. If you have a source archive or a local checkout, use the [manual installer](docs/integration.md#install-into-an-existing-host).

```sh
npx -y shadcn@4.23.0 add 'OWNER/REPOSITORY/portfolio-ai#PUBLISHED_REF'
```

Review the file targets before installing. Use `.portfolio-ai/SETUP.md` to connect your layout, approve public sources, and test with mocks. The same [UI customization guide](components/portfolio-chat/UI_CUSTOMIZATION.md) comes with the panel. Node 24, Next 16 and React 19 are the tested baseline. [Registry file targets](registry.json) · [Manual setup and example](docs/integration.md#install-into-an-existing-host) · [Upgrade a customized installation](docs/integration.md#upgrade-a-customized-installation)

## Local development

- [Preview the widget in a local Vite portfolio](docs/integration.md#vite-local-preview)
- [Try Qwen in the local preview](docs/integration.md#preview-qwen-locally)
- [Build the Atlas example and run tests](docs/integration.md#example-and-tests)
- [Code layout and architecture](docs/architecture.md#repository-layout) and [troubleshooting](docs/evaluation.md)

## License

The kit and fictional example are covered by the [MIT license](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for dependencies and model licenses.
