# Advanced Hosted Setup

Use the Advanced workflow to deploy Generated Answers, Question Logging, or both. It runs in your portfolio's GitHub repository and deploys a separate assistant project in your Vercel account. The runner installs Vercel CLI `68.0.0`, the version used in the reference deployment. You can complete setup in GitHub, Vercel, and Supabase.

## Prepare the assistant project

1. For a first installation, use [Basic Setup](../README.md#basic-setup) with a public test portfolio and a separate assistant project. Verify that `/setup` lists the expected pages and the widget gives a cited excerpt. You can later use that project as your assistant or repeat these steps against your production portfolio and assistant.
2. In the assistant project, use the Next.js preset, Node.js 24, and the Kit's build and install commands. Enable **Automatically expose System Environment Variables**. Remove any model or database keys from project or team variables inherited by the build, including entries scoped to Production. Store the keys only in GitHub Secrets. [Vercel system variables](https://vercel.com/docs/environment-variables/system-environment-variables) · [Build and runtime isolation](security.md#isolate-builds-and-runtime-credentials)
3. In the assistant project, copy the Project ID from **Settings → General**. Get the owning scope's ID from the Vercel team settings. Create a Vercel access token scoped to the assistant's owning team, and use a token lifetime you can manage. [Project ID](https://vercel.com/docs/project-configuration/general-settings#project-id) · [Team ID](https://vercel.com/docs/accounts#find-your-team-id) · [Access tokens](https://vercel.com/account/settings/tokens)

## Copy and configure the workflow

Copy [deploy-portfolio-ai-advanced.yml](../examples/deploy-portfolio-ai-advanced.yml) to `.github/workflows/deploy-portfolio-ai-advanced.yml` on your **portfolio repository's default branch**. Use a branch you control and restrict changes to the workflow, since it can deploy and uses your repository's secrets.

In the portfolio repository, go to **Settings → Secrets and variables → Actions**. Add non-sensitive settings under **Variables** and credentials under **Secrets**. Set the common configuration, then add only the inputs for your enabled features. [GitHub Variables](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables) · [GitHub Secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets)

| Kind | Name | Value |
| --- | --- | --- |
| Variable | `ASSISTANT_VERCEL_ORG_ID` | ID of the Vercel team that owns the assistant |
| Variable | `ASSISTANT_VERCEL_PROJECT_ID` | Project ID of the separate Vercel **assistant** project |
| Variable | `PORTFOLIO_SITE_ORIGIN` | Exact public HTTPS portfolio origin, such as `https://portfolio.example.com` |
| Secret | `VERCEL_TOKEN` | Vercel access token with deployment access to the assistant project |
| Variable, optional | `PORTFOLIO_RETRIEVAL_MODE` | `keyword` selects Standard Search (Keyword Search), the default. `hybrid` selects Enhanced Search (Hybrid Search). |
| Variable, optional | `PORTFOLIO_AI_TIMING` | Set to `1` to log timing, answer mode, and fallback reasons during testing |
| Variable, optional | `PORTFOLIO_SOURCE_PATHS` or `PORTFOLIO_SOURCE_EXCLUDE_PATHS` | An exact source list, or exclusions for automatic discovery. See [source selection](integration.md#knowledge-sources). |
| Variable, optional | `PORTFOLIO_AI_SOURCE_REVISION` | Full 40-character commit SHA from the canonical Source Kit. Leave blank to use the `v1.2.7` workflow's tested source revision, `23a8ef3d8c5907c25d6780f322c6248be9eb83ea`. Upgrade deliberately by testing a new SHA before changing the live installation. |

The workflow deploys an archive of the pinned Kit source. For layouts that require a custom source manifest in the assistant checkout, see the [manual source configuration](integration.md#knowledge-sources).

### Choose features

| Features | Set these Variables | Additional configuration |
| --- | --- | --- |
| Excerpts only | Omit both feature flags or set both to `0` | None |
| Generated Answers only | `PORTFOLIO_HOSTED_MODEL=1` | Provider and Supabase quota |
| Question Logging only | `PORTFOLIO_HOSTED_QUESTION_LOG=1` | Supabase question log |
| Both | Set both flags to `1` | Provider and Supabase quota, plus the question log in the same project or a separate project |

#### Generated Answers

Set the Variable `PORTFOLIO_AI_PROVIDER` to the provider you choose. Use a model that supports text generation and the structured output required by the selected provider mode. Check model availability and pricing with your provider and validate your chosen model on a staged deployment.

| Provider | Required Variables and Secrets | Optional Variables |
| --- | --- | --- |
| Qwen (`qwen`) | `QWEN_API_KEY` Secret and `QWEN_BASE_URL` Variable for your regional Model Studio endpoint ending in `/compatible-mode/v1` | `QWEN_MODEL` defaults to `qwen3.7-flash`. `QWEN_JSON_MODE` defaults to `object`. Use `schema` only with a model and endpoint that support it. Where the model supports it, set `QWEN_ENABLE_THINKING` to `true` or `false`. |
| OpenAI (`openai`) | `OPENAI_API_KEY` Secret | `PORTFOLIO_AI_MODEL` defaults to `gpt-4o-mini` |
| Vercel AI Gateway (`gateway`) | `AI_GATEWAY_API_KEY` Secret | `PORTFOLIO_AI_MODEL` defaults to `openai/gpt-4o-mini`. Use a Gateway model ID in `provider/model` form. |

Use a Qwen pay-as-you-go API key that matches the selected region. The reference deployment verified Qwen with `qwen3.7-flash` and JSON object mode. Other model IDs can work with compatible endpoints and output support. [Model Studio base URLs](https://www.alibabacloud.com/help/en/model-studio/base-url) · [Provider and quota details](security.md#protect-requests-and-model-spending)

In a Supabase project you control, [apply the quota migrations](security.md#protect-requests-and-model-spending). For an existing installation, check which migrations are pending and plan the database and server cutover together. [Upgrade existing Supabase quota and analytics](security.md#upgrade-existing-supabase-quota-and-analytics)

| Kind | Name | Value |
| --- | --- | --- |
| Variable | `PORTFOLIO_AI_QUOTA_SUPABASE_URL` | Quota project's HTTPS API origin on `supabase.co` |
| Secret | `PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY` | Quota project's server-side secret key or legacy `service_role` key |
| Variable | `PORTFOLIO_AI_QUOTA_PER_MINUTE` | Maximum reserved calls per minute |
| Variable | `PORTFOLIO_AI_QUOTA_PER_DAY` | Maximum reserved calls per UTC day |
| Variable | `PORTFOLIO_AI_DAILY_BUDGET_USD` | Daily reservation budget in USD |
| Variable | `PORTFOLIO_AI_INPUT_USD_PER_MILLION` | Conservative USD price per million input tokens for your model |
| Variable | `PORTFOLIO_AI_OUTPUT_USD_PER_MILLION` | Conservative USD price per million output tokens for your model |

Apply the [per-IP Firewall rule](security.md#limit-public-chat-requests) to protect the public chat endpoint. Set spending controls in your provider account. The shared quota reserves estimated cost up front and can deny a request before generation. Set a daily budget that covers at least one reservation if you want to allow model calls. Review actual usage and charges in the provider dashboard. [Reservation estimate](security.md#protect-requests-and-model-spending)

#### Question Logging

[Apply the two question log migrations](security.md#optional-hosted-question-logging) in the Supabase project that will store the logs. Configure one of these connections.

- **Logging alone or a dedicated logging project** Set the Variable `PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_URL` to the logging project's HTTPS API origin on `supabase.co`, and set the Secret `PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_SECRET_KEY` to its server-side secret key or legacy `service_role` key.
- **Logging and quota in the same project** Apply both sets of migrations in that project. With both features enabled, leave the two logging connection settings unset to reuse the quota connection. Set both logging settings if you want a separate connection.

Publish a visitor notice and set up access and deletion before enabling logging for real users. [Logging privacy and retention](security.md#optional-hosted-question-logging)

## Stage and verify the first deployment

If Deployment Protection covers the generated deployment URL, use the assistant project's **Protection Bypass for Automation** feature to create a secret and save it in GitHub as `ASSISTANT_VERCEL_AUTOMATION_BYPASS_SECRET`. The workflow uses it in the request header for its read-only check. Keep Deployment Protection active and treat this value as a deployment access credential. [Protection Bypass for Automation](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation)

1. Leave automatic refresh and promotion disabled. In the portfolio repository's **Actions** tab, select **Deploy Portfolio AI Advanced → Run workflow** on the default branch. The workflow stages a production-target deployment with its own URL so production-only settings work during verification. It uses `--skip-domain` to keep the current production domain serving its existing deployment. [Vercel staged deployments](https://vercel.com/docs/cli/deploy#skip-domain)
2. Open `/setup` on the deployment URL in the workflow job summary. Sign in to Vercel if Deployment Protection asks you to. Check the portfolio origin, retrieval mode, expected sources, and model status. Use an approved test source and a fictional question to verify a citation. Check the staged embed on your test portfolio and keep real traffic on the current assistant while testing.
3. For Generated Answers, check the model status in `/setup`. If the page links to **AI-Generated Answers** setup, open it to confirm your model. Run a limited test within your chosen budget to verify the provider call, the quota reservation, and the citation. Verify that an exhausted test quota returns an excerpt without another provider call. [Generated answer verification](evaluation.md#verify-optional-model-replies)
4. For Question Logging, check the new synthetic row in `portfolio_ai_question_log`. Review the answer and verify that test contact or credential patterns were masked. Set up retention before opening the widget to visitors. [Logging verification](security.md#optional-hosted-question-logging)

The workflow stops on missing required configuration. Wrong or expired runtime credentials can pass the local configuration check. With usable sources, generation or quota failures return cited excerpts. Logging failures leave the answer available and emit a configuration warning. Test each enabled feature before promotion.

If upgrading an existing assistant, disable the conflicting deployment paths before promotion. When the tests pass, use **Promote to Production** on the staged deployment in the assistant's Vercel dashboard. Keep the previous deployment available for rollback. On a newly assigned domain, copy the embed from `/setup` on the live assistant domain. Verify the widget on the published portfolio. [Promote a deployment](https://vercel.com/docs/cli/promote) · [Rollback](https://vercel.com/docs/instant-rollback)

## Enable automatic refresh

First give the Advanced workflow sole control of deployments to the **assistant** project. Keep the **portfolio** project's own publishing workflow and Git connection active.

1. Disable or remove the old `refresh-portfolio-knowledge.yml` workflow and any other caller of the assistant's Basic Deploy Hook. Delete the old hook in the assistant project's **Settings → Git → Deploy Hooks** and remove its `PORTFOLIO_AI_DEPLOY_HOOK_URL` secret from the publishing system. [Vercel Deploy Hooks](https://vercel.com/docs/deploy-hooks)
2. In the **assistant** project, disconnect its Git repository under **Settings → Git → Connected Git Repository**. The Advanced workflow uses the project's IDs to deploy and can run without the assistant Git integration. [Disconnect Git](https://vercel.com/docs/project-configuration/git-settings#disconnect-your-git-repository)
3. If your portfolio publishes through Vercel's GitHub integration, enable **Settings → Git → Repository Dispatch Events** in the **portfolio** project. In GitHub Actions Variables, set `PORTFOLIO_VERCEL_PROJECT_ID` to that portfolio project's ID. It must differ from the assistant ID. The workflow listens for `vercel.deployment.promoted` events for that exact project and the production environment. [Vercel Repository Dispatch Events](https://vercel.com/docs/git/vercel-for-github#repository-dispatch-events)
4. Publish a small public test change and verify the event-triggered run and its staged deployment. Once ready for unattended updates, set the Variable `PORTFOLIO_AI_AUTO_PROMOTE=1`. A matching event then stages the deployment, checks `/setup`, and promotes if the check passes. The check reads the snapshot and local configuration. Manual runs always stage for review. If the deployment or check fails, the prior domain assignment remains in service.

The workflow uses `vercel api` with `VERCEL_TOKEN` and the configured Team ID to promote the verified deployment. This path supports Vercel tokens whose scope allows project operations but excludes user profile lookups. The workflow confirms that Vercel has made the staged deployment the production target before reporting success. If Vercel accepts a promotion but confirmation times out, check the project's Production deployment before retrying. [Vercel API CLI](https://vercel.com/docs/cli/api) · [Production promotion API](https://vercel.com/docs/rest-api/projects/point-production-traffic-to-a-given-deployment)

Every refresh uses the same GitHub Variables, Secrets, retrieval mode, and Source Kit commit. You only update these settings when changing options, rotating credentials, or selecting a verified release. If you publish on another platform, use a manual workflow run and promote the tested deployment after your portfolio is live.

## Change configuration or upgrade

Set `PORTFOLIO_AI_AUTO_PROMOTE=0` before changing configuration, rotating a secret, or pinning a new release SHA. The automatic check only verifies the `/setup` snapshot and local model configuration. Run and verify a manual staged deployment with the changed settings, promote it, then re-enable automatic promotion if desired. To disable generation or logging, set the respective flag to `0` and follow that same staged process. Review and protect or remove older deployments that still carry legacy runtime configuration.

Before a database migration, check both the old and new runtime's schema requirements. The quota rename preserves records, counters and permissions. Older runtimes still expect the old object names. If you need an uninterrupted service while staging against the new schema, use an isolated test database for staging. For the live cutover, coordinate the database migration and server promotion in one maintenance window. [Database upgrade steps](security.md#upgrade-existing-supabase-quota-and-analytics)
