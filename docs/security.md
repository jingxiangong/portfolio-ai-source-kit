# Security, configuration and deployment

Keep `.env.local`, Supabase server credentials, model API keys, generated corpora and build output out of Git and client bundles. The included example has placeholders only. Hosted question logging is off by default.

## Isolate builds and runtime credentials

Deploy one assistant for each portfolio in an account its owner controls. Load the widget from that assistant's HTTPS address. Excerpt answers require no model call. If you enable Hosted Question Logging, the assistant can store accepted questions and excerpt replies in your configured Supabase project. Hosting providers may keep their own access logs. Leave request-body logging disabled on the hosting platform and any reverse proxy. The supplied Vercel build disables Next.js telemetry. [Question logging](#optional-hosted-question-logging) · [Next.js telemetry](https://nextjs.org/telemetry)

Keep production model keys, database keys and assistant tokens in the runtime only. For a self-hosted assistant, run `npm run build` without those credentials, then start the app with `npm start` and the runtime-only variables. Include the same portfolio origin and approved source settings at build and runtime. For optional external services in a self-hosted production runtime, set `PORTFOLIO_AI_DEPLOYMENT=production` there. A native loopback development session can use separately configured test credentials if you enable the optional features.

Source capture launches Chromium with a restricted environment. Local and containerized installs use Chrome's sandbox and should run as an unprivileged user. The supplied Vercel Linux browser runs within the platform's build environment without Chrome's own sandbox. This browser path refuses assistant, model and database credentials in its environment or standard build env files. Use the standard Vercel Git build for excerpts. Use a deployment with separate build and runtime credentials for optional model calls or stored questions. Approve only the public pages you control. [Puppeteer sandbox setup](https://pptr.dev/troubleshooting#setting-up-chrome-linux-sandbox)

Keep production secrets scoped to the production runtime. Enable Vercel System Environment Variables so the application can identify the deployment environment. Only a verified Vercel production environment can enable external services. Preview returns excerpts and disables persistence even if the opt-in flags and keys are inherited. Use Deployment Protection for private previews. [Vercel system variables](https://vercel.com/docs/environment-variables/system-environment-variables)

### Vercel Hobby model deployment

Use the Advanced GitHub Actions workflow for a Hosted installation that generates answers or stores questions. It uses a pinned Source Kit commit and the same runtime settings for every refresh. It supports staging and verification before the assistant's production domain is assigned. [Advanced Hosted Setup](advanced-setup.md)

Use a Vercel Hobby project for eligible personal, non-commercial use. Start with an excerpt deployment to verify the public source capture and citations. Enable access to System Environment Variables in the project settings. Keep the edge per-IP limit on the chat route and use Supabase for model quota if your plan has one rate-limit rule. Configure the quota and provider spending controls before enabling generation. [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Public chat limits](#limit-public-chat-requests) · [Quota and provider setup](#protect-requests-and-model-spending)

#### Manual CLI deployment

1. Install Vercel CLI `68.0.0` before loading deployment credentials. Link a clean checkout at a verified Source Kit commit to the assistant's Vercel project. Keep model keys, database keys and assistant tokens out of project or team variables inherited by the build and out of build env files. Vercel's Production variable scope selects the deployment environment. Project variables can still reach both the build and functions, including write-only Secret variables and legacy Sensitive variables. [Vercel project linking](https://vercel.com/docs/cli/link) · [Vercel environment variables](https://vercel.com/docs/environment-variables) · [Vercel Secret variables](https://vercel.com/docs/environment-variables/sensitive-environment-variables)
2. Use a trusted terminal or deployment job. Load credentials into that process from your secret store with command tracing disabled. The CLI reads a named `--env` argument from the invoking process without placing its value in the command line. Pass the public portfolio origin and any optional source selection or retrieval settings to both build and runtime. Pass runtime flags, provider credentials and quota settings only with `--env`. [Vercel deployment flags](https://vercel.com/docs/cli/deploy#env)

   This example uses OpenAI and Supabase quota. Supply the named values in the deployment process before running it.

   ```sh
   vercel deploy --prod --skip-domain \
     --build-env PORTFOLIO_SITE_ORIGIN \
     --env PORTFOLIO_SITE_ORIGIN \
     --env PORTFOLIO_HOSTED_MODEL=1 \
     --env PORTFOLIO_AI_PROVIDER=openai \
     --env OPENAI_API_KEY \
     --env PORTFOLIO_AI_QUOTA_SUPABASE_URL \
     --env PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY \
     --env PORTFOLIO_AI_QUOTA_PER_MINUTE \
     --env PORTFOLIO_AI_QUOTA_PER_DAY \
     --env PORTFOLIO_AI_DAILY_BUDGET_USD \
     --env PORTFOLIO_AI_INPUT_USD_PER_MILLION \
     --env PORTFOLIO_AI_OUTPUT_USD_PER_MILLION
   ```

3. Check the deployment's build log for successful public source capture. If the build rejects credentials, review the inherited build settings and env files before retrying. Open `/setup` on the new production deployment to check the model status. If the page links to **AI-Generated Answers** setup, open it to confirm your model. Use a controlled test request to verify quota, key validity, and provider health. [Verify optional model replies](evaluation.md#verify-optional-model-replies)

Open `/setup` on the generated URL to check this production-target deployment before switching domains. Promote the deployment after verification. [Staged production deployment](https://vercel.com/docs/cli/deploy#skip-domain)

For this workflow, use the same runtime-only deployment command when releasing updates or refreshing knowledge. The runtime flags apply to that deployment. Ordinary Git and Deploy Hook builds in a project configured for excerpts continue to serve excerpts.

### Withdraw an approved page

For automatic discovery, add the path to `PORTFOLIO_SOURCE_EXCLUDE_PATHS`. For curated sources, remove the page from the path list or manifest. Rebuild and check `/setup` and the same question and citation. Hosted rejects snapshots built for a different site or source configuration. If you need an immediate takedown, disable access to the assistant at your hosting boundary and remove its embed. Setting `PORTFOLIO_HOSTED_ENABLED=0` and redeploying disables the current chat and embed. Protect or remove previously deployed versions containing the old snapshot and verify that their URLs cannot serve the withdrawn data.

## Protect requests and model spending

Start with excerpts. They need no provider or database credentials. A per-IP edge limit protects the chat route in both excerpt and model modes. Hosted also enforces 60 requests per minute and two active requests per process. Configure the edge limit for the whole deployment because each instance has its own counters.

When you enable generated replies, configure a shared quota backend and set spending controls in your provider account. The request limit protects server work, the Kit quota counts model calls, and provider controls apply to actual account spend. Review the provider's enforcement and timing before enabling public traffic. [Limit public chat requests](#limit-public-chat-requests) · [Hosted model setup](advanced-setup.md#generated-answers) · [Model Studio budget management](https://www.alibabacloud.com/help/en/model-studio/budget-management)

| Quota backend | Setup and scope |
| --- | --- |
| Vercel Firewall SDK | For Hosted on Vercel production, create a Firewall rule using the `@vercel/firewall` condition and Rate Limit ID `portfolio-ai-qwen`. Set a request window, count and Deny action, then publish the rule. Enable Vercel system environment variables and redeploy. The rule counts model calls in one shared bucket per region. |
| Supabase | For Next.js or Hosted, apply the quota migrations below in order and set server-side `PORTFOLIO_AI_QUOTA_SUPABASE_URL` and `PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY`. Hosted selects this backend when either scoped variable is present, so configure both together. It enforces minute and daily limits and reserves against a daily budget. |
| Dedicated PostgreSQL login | For Hosted, set `PORTFOLIO_HOSTED_QUOTA_DATABASE_URL` at runtime with a TLS-verified connection to the same quota function. Omit both Supabase REST variables. The same minute, daily, and USD reservation limits apply. |

For a shared Supabase project where Hosted exclusively serves the canonical quota, use the [optional quota role SQL](../supabase/hosted-quota-role.sql). It creates a role without a login, grants it access to the canonical reservation function, and revokes that function's grant from `service_role`. Preserve the legacy function's privileges and confirm both directions before cutover. Enable login and set a strong credential privately with your database administration tool. Set a connection string from the project dashboard with the dedicated username, using the project-qualified username on Supabase's shared pooler. If required, download the CA certificate from the database settings and pass the PEM as `PORTFOLIO_HOSTED_QUOTA_DATABASE_CA`. The adapter verifies the server TLS certificate and does not use named prepared statements. [Supabase PostgreSQL connections](https://supabase.com/docs/guides/database/connecting-to-postgres)

For a new Supabase installation, apply the [quota schema](../supabase/migrations/202611100001_portfolio_ai_analytics.sql), the [quota permissions migration](../supabase/migrations/202611290001_portfolio_ai_quota_grants.sql), and the [name migration](../supabase/migrations/202611300001_portfolio_ai_analytics_rename.sql) in that order. The service role inserts into `portfolio_ai_events` and reserves quota through `portfolio_ai_reserve_quota`, which updates `portfolio_ai_quota`.

The Supabase migration enables row-level security and limits application grants. Set `PORTFOLIO_AI_QUOTA_PER_MINUTE`, `PORTFOLIO_AI_QUOTA_PER_DAY`, `PORTFOLIO_AI_DAILY_BUDGET_USD`, `PORTFOLIO_AI_INPUT_USD_PER_MILLION` and `PORTFOLIO_AI_OUTPUT_USD_PER_MILLION`. Use conservative rates for the highest possible input tier. Each call reserves against a conservative estimate of 100,000 input and 700 output tokens. The reservation ledger tracks estimated budget. The provider dashboard tracks usage and charges.

Both Hosted and native generation reserve before making the provider call. Failed or cancelled calls can consume reservations. Safety refusals, clarifications and insufficient-evidence replies return before reservation. Local model preview uses the provider directly without the shared quota.

Hosted answers with a cited excerpt when usable evidence exists and model quota or generation fails. Native Next.js responds with `429` for an exhausted model quota and `503` when the quota service is unavailable. Set `PORTFOLIO_AI_TIMING=1` to distinguish a model reply from an excerpt and see the fallback reason. [Verify optional model replies](evaluation.md#verify-optional-model-replies)

For Qwen, select a regional Model Studio pay-as-you-go endpoint matching your key. Set `PORTFOLIO_AI_PROVIDER=qwen`, `QWEN_API_KEY`, `QWEN_BASE_URL` and `QWEN_MODEL`. Use the base URL ending in `/compatible-mode/v1`. Start with `QWEN_JSON_MODE=object` for `qwen3.7-flash`. Use `schema` with a compatible provider endpoint. The server validates structured output in both modes. For OpenAI or AI Gateway set `PORTFOLIO_AI_PROVIDER=openai` or `gateway`, the corresponding `OPENAI_API_KEY` or `AI_GATEWAY_API_KEY`, and optionally `PORTFOLIO_AI_MODEL`. Native generation also requires `PORTFOLIO_AI_MODEL_ENABLED=1`. To use an alternative model on a native public deployment, include its `provider/model` in `allowedPublicModels` and configure the applicable provider prices and quota.

Tell visitors that generated replies send their question and selected public evidence to the chosen provider. For the native Next.js integration, also disclose that recent conversation turns included in the request are sent with the question.

### Upgrade existing Supabase quota and analytics

Apply the [name migration](../supabase/migrations/202611300001_portfolio_ai_analytics_rename.sql) before deploying the updated server. If the database has the original schema and is missing `202611290001`, apply the [quota permissions migration](../supabase/migrations/202611290001_portfolio_ai_quota_grants.sql) first. Repeat the steps for each project if quota and analytics use separate Supabase projects.

The migration renames the tables and reservation function in one transaction. It preserves event rows, quota counters, ownership, grants and row-level security. If the database has a mix of old and new objects, the migration stops before changing them. Supabase CLI installations retain the original migration timestamps. Keep a single SQL file per timestamp in your checkout so the CLI can apply the pending migrations in order. [Supabase migration history](https://supabase.com/docs/guides/deployment/database-migrations)

Coordinate the rename and redeploy in one maintenance window. Previous deployments still call the old names. If you need the assistant available during the cutover, use excerpt mode and pause analytics until the upgraded server is ready.

## Control access to the native Next.js integration

Local browser access requires the loopback-bound dev script and `PORTFOLIO_AI_LOCAL_DEV=1`. Keep the optional evaluation bearer token of at least 32 characters on the server. Public deployment requires `PORTFOLIO_AI_PUBLIC_ENABLED=1`, an exact HTTPS `PORTFOLIO_AI_PUBLIC_ORIGIN` and the configured abuse controls. Use the origin check for browser traffic and apply authentication or edge controls where your deployment needs them.

For Vercel Preview, use an isolated project and enable platform Deployment Protection before enabling `PORTFOLIO_AI_PROTECTED_PREVIEW=1`. Verify unauthenticated requests to the actual preview URL and aliases are denied, then verify origin validation and cited excerpts. Atlas adds basic response headers in its Next config. Chat and click requests also use an origin-only referrer so protected page paths and queries stay out of their referrer headers.

Set `PORTFOLIO_AI_ANALYTICS=1` and provide dedicated `PORTFOLIO_AI_ANALYTICS_SUPABASE_URL` and `PORTFOLIO_AI_ANALYTICS_SUPABASE_SECRET_KEY` to opt in to native session and event metadata. These events record counts and outcomes without raw questions and answers. Add the optional click endpoint to the panel config only when you want to send click events. `PORTFOLIO_AI_TIMING=1` independently logs latency and token counts.

## Limit public chat requests

Apply per-IP rate limits on the assistant deployment that receives chat requests. For the Hosted assistant on Vercel, open **Firewall → Configure → New Rule** and match **Request Path** `/api/preview`, **Method** `POST`, and **Environment** `Production`. Select **Rate Limit** with **IP** as the key and start with **5 requests per 60-second fixed window** and a **429** response. Publish the rule and review its matches in Firewall. On other hosts, configure the equivalent rule at your edge or reverse proxy for the route that receives questions. [Vercel rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting)

For a native installation, apply limits to your configured chat route and, if you enable analytics, to its click route. The example uses `/api/studio-assistant` and `/api/studio-assistant/click`.

On a single-rule Vercel plan, use the rule for per-IP protection and use Supabase for model quota if you enable generation. If your project uses its rule for the `portfolio-ai-qwen` SDK backend, apply a per-IP limit at another edge you control. Check the current rule allowance for your plan. [Vercel plan limits](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting#limits) · [SDK counting keys](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting-sdk#custom-rate-limit-keys)

## Optional Hosted question logging

Question logging is off by default and works independently of model generation. To enable it, connect your Hosted assistant to a Supabase project you control. Each installation writes accepted questions and any replies, including excerpts, to its configured project. A dedicated chat project lets you manage log access and retention separately from your portfolio data. You can use the same database as quota by applying both sets of migrations, or configure a dedicated database connection. [Advanced logging configuration](advanced-setup.md#question-logging)

1. In your project's Supabase SQL Editor, apply the [question log migration](../supabase/migrations/202611260001_portfolio_ai_question_log.sql), then the [answer column migration](../supabase/migrations/202611260002_portfolio_ai_question_log_answer.sql). If you already log questions, apply only the answer migration before redeploying. The table uses row-level security and the server role can insert rows.
2. Set `PORTFOLIO_HOSTED_QUESTION_LOG=1`, `PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_URL`, and `PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_SECRET_KEY` in the assistant's production server runtime after the capture build. The logging credentials are separate from model quota configuration.
3. Redeploy and submit a fictional test question. In Supabase **Table Editor**, check the `question` and `answer` columns in `portfolio_ai_question_log`. Each row also stores the submission time, approved page path when available, and answer status. The answer is empty for historical records and errors that prevented a reply.

Before enabling logging, publish a privacy notice that tells visitors what you record, why, and how long you retain it. Restrict database access to people who need it, and set up the retention process below. The app masks common contact and credential patterns in both log fields. Free-form text can still contain personal information, so treat both columns as private. The provider receives a separate request when generation is enabled. Use synthetic questions in public examples. To stop collecting questions and replies, set `PORTFOLIO_HOSTED_QUESTION_LOG=0` and redeploy. Previously stored records are subject to your retention and deletion policy.

For automatic cleanup, enable Cron in your Supabase project's **Integrations → Cron**. From the project dashboard, create a SQL job named `portfolio-ai-question-log-retention` that runs daily, for example at `17 3 * * *`. Paste the [retention query](../supabase/question-log-retention.sql) and adjust the default `14 days` to match your site's retention period. Check **History** after the first run. Use the job's **Active** toggle to pause cleanup. Projects that prefer manual cleanup can use the same query in the SQL Editor. [Supabase Cron setup](https://supabase.com/docs/guides/cron/quickstart)
