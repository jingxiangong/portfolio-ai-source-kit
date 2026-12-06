# Security, configuration and deployment

Keep `.env.local`, `.env.portfolio-ai`, Supabase server credentials, model API keys, generated corpora and build output out of Git and client bundles. The included example has placeholders only. Hosted question logging is off by default.

## Isolate builds and runtime credentials

Deploy one assistant for each portfolio in an account its owner controls. Load the widget from that assistant's HTTPS address. Excerpt answers require no model call. If you enable Hosted Question Logging, the assistant can store accepted questions and excerpt replies in your configured Supabase project. Hosting providers may keep their own access logs. Leave request-body logging disabled on the hosting platform and any reverse proxy. The supplied Vercel build disables Next.js telemetry. [Question logging](#optional-hosted-question-logging) · [Next.js telemetry](https://nextjs.org/telemetry)

Enhanced Search disables ONNX Runtime's 1DS telemetry by default before loading the local inference library. An explicit host setting for `ORT_DISABLE_TELEMETRY` takes precedence. Standard Search runs without ONNX inference. [ONNX Runtime privacy documentation](https://raw.githubusercontent.com/microsoft/onnxruntime/6af1a93/docs/Privacy.md)

Keep production model keys, database keys and assistant tokens in the runtime only. A Hosted assistant reads the supported model settings from the private `.env.portfolio-ai` at runtime on a self-hosted server. An explicit `PORTFOLIO_HOSTED_MODEL=0` in the server environment takes priority over saved settings. The Hosted build rejects known provider keys, database credentials, and assistant access tokens in its process environment and in Next.js build env files such as `.env.local`. This check covers the corresponding `NEXT_PUBLIC_` settings. Set the same public origin and approved source settings at build and runtime. Start the self-hosted app with `npm start` and set `PORTFOLIO_AI_DEPLOYMENT=production` in its server environment. A native loopback development session can use separately configured test credentials.

Source capture launches Chromium with a restricted environment. Local and containerized installs use Chrome's sandbox and should run as an unprivileged user. The supplied Vercel Linux browser runs within the platform's build environment without Chrome's own sandbox. This browser path refuses assistant, model and database credentials in its environment or standard build env files. Use the standard Vercel Git build for excerpts. Use a deployment with separate build and runtime credentials for optional model calls or stored questions. Approve only the public pages you control. [Puppeteer sandbox setup](https://pptr.dev/troubleshooting#setting-up-chrome-linux-sandbox)

Keep production secrets scoped to the production runtime. Enable Vercel System Environment Variables so the application can identify the deployment environment. Only a verified Vercel production environment can enable external services. Preview returns excerpts and disables persistence even if the opt-in flags and keys are inherited. Use Deployment Protection for private previews. [Vercel system variables](https://vercel.com/docs/environment-variables/system-environment-variables)

### Vercel Hobby model deployment

Use AI Model Setup for a single runtime-only model deployment. Use the optional Advanced GitHub Actions workflow to reuse the same runtime settings on every refresh, stage a release before promotion, or configure the bundled question logging workflow. [AI Model Setup](../README.md#ai-model-setup) · [Advanced Hosted Setup](advanced-setup.md)

Use a Vercel Hobby project for eligible personal, non-commercial use. Start with an excerpt deployment to verify the public source capture and citations. Enable access to System Environment Variables in the project settings. Keep the edge per-IP limit on the public chat route and review the spending controls available in your provider account. [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Public chat limits](#limit-public-chat-requests) · [Quota and provider setup](#protect-requests-and-model-spending)

#### Guided CLI deployment

Install Vercel CLI with `npm install -g vercel` and sign in with `vercel login`. Link a clean Source Kit folder to the **assistant** project with `vercel link`. Keep `PORTFOLIO_SITE_ORIGIN` and your approved-source settings in the Vercel project's environment variables. For a new project, you can pass its public site origin with `--portfolio-url https://your-portfolio.example`. From the linked folder, run `node scripts/setup-ai-model.mjs vercel`, choose Qwen or OpenAI, and enter the provider key at the hidden prompt. Use a trusted terminal with Node child-process debugging and command tracing disabled. Vercel project environment variables can also reach the capture build, including credentials scoped to Production. [Vercel environment variables](https://vercel.com/docs/environment-variables)

AI Model Setup creates a production-target candidate for manual promotion. Use Deployment Protection to restrict access to its generated URL when it contains a real key. Open `/setup` and confirm the expected portfolio and configured provider. To verify an actual generated reply, use a controlled test and account for provider charges. Promote the verified candidate in the Vercel dashboard. [Deployment Protection](https://vercel.com/docs/deployment-protection) · [Verify model replies](evaluation.md#verify-optional-model-replies)

For a direct CLI setup, run the guided command again when a published portfolio change or Source Kit update needs a fresh snapshot. Repository builds and Deploy Hooks use project-level settings. Their deployments do not carry keys passed to an earlier candidate. For manual control over production domains, you can turn off **Auto-assign Custom Production Domains** under **Settings → Environments → Production → Branch Tracking** and promote a verified candidate yourself. [Vercel production promotion](https://vercel.com/docs/deployments/promoting-a-deployment#staging-and-promoting-a-production-deployment)

If you already use the Advanced workflow, keep deploying with it to preserve the runtime settings it supplies on each deployment. If you choose to migrate away, first carry over the relevant origin, source selection, logging and quota settings. Store any credentials that the build cannot access in a private runtime secret store. [Maintain an existing installation](advanced-setup.md#maintain-an-existing-installation)

#### Manual CLI deployment

1. Install Vercel CLI `68.0.0` before loading deployment credentials. Link a clean checkout at a verified Source Kit commit to the assistant's Vercel project. Keep model keys, database keys and assistant tokens out of project or team variables inherited by the build and out of build env files. Vercel's Production variable scope selects the deployment environment. Project variables can still reach both the build and functions, including write-only Secret variables and legacy Sensitive variables. [Vercel project linking](https://vercel.com/docs/cli/link) · [Vercel environment variables](https://vercel.com/docs/environment-variables) · [Vercel Secret variables](https://vercel.com/docs/environment-variables/sensitive-environment-variables)
2. Use a trusted terminal or deployment job. Load credentials into that process from your secret store with command tracing disabled. The CLI reads a named `--env` argument from the invoking process without placing its value in the command line. Pass the public portfolio origin and any optional source selection or retrieval settings to both build and runtime. Pass runtime flags, provider credentials and quota settings only with `--env`. [Vercel deployment flags](https://vercel.com/docs/cli/deploy#env)

   This example uses OpenAI and the built-in model limits. Supply the named values in the deployment process before running it.

   ```sh
   vercel deploy --prod --skip-domain \
     --build-env PORTFOLIO_SITE_ORIGIN \
     --env PORTFOLIO_SITE_ORIGIN \
     --env PORTFOLIO_HOSTED_MODEL=1 \
     --env PORTFOLIO_AI_PROVIDER=openai \
     --env OPENAI_API_KEY
   ```

3. Check the deployment's build log for successful public source capture. If the build rejects credentials, review the inherited build settings and env files before retrying. Open **AI-generated Answers** from `/setup` to check the model status. Use a controlled test request to verify the key, provider and any quota you enabled. [Verify optional model replies](evaluation.md#verify-optional-model-replies)

Open `/setup` on the generated URL to check this production-target deployment before switching domains. Promote the deployment after verification. [Staged production deployment](https://vercel.com/docs/cli/deploy#skip-domain)

For this workflow, use the same runtime-only deployment command when releasing updates or refreshing knowledge. The runtime flags apply to that deployment. Ordinary Git and Deploy Hook builds in a project configured for excerpts continue to serve excerpts.

### Rotate or retire model credentials

1. **Rotate.** Repeat setup with the replacement key. On Vercel, verify the candidate and promote it. Include `--portfolio-url` again if you supplied it before. On a self-hosted server, restart each instance so it loads the new settings. Revoke the old key at its provider after the replacement is live. Revoke a suspected compromised key immediately.
2. **Turn generation off.** On Vercel, stage an excerpt candidate with `node scripts/setup-ai-model.mjs vercel --off`, check its answer mode and promote it. On a self-hosted server, use `node scripts/setup-ai-model.mjs local --off` or set `PORTFOLIO_HOSTED_MODEL=0` in the runtime, then restart each instance. For Native production, set `PORTFOLIO_AI_MODEL_ENABLED=0` in the private runtime and restart. Local `--off` leaves saved keys in the dotenv file. Revoke retired keys and remove their entries from local files or the runtime secret store when turning generation off permanently.
3. **Review older deployments.** Vercel keeps each deployment's original runtime settings, including deployments reachable by a generated URL and versions you can roll back to. Protect retained old URLs or remove deployments you no longer need. Verify that unauthenticated requests to retained generated URLs are denied. Provider revocation stops old deployments from using the retired key even if an old URL remains reachable. [Vercel deployment protection](https://vercel.com/docs/deployment-protection) · [Vercel environment variable changes](https://vercel.com/docs/environment-variables/managing-environment-variables)

### Withdraw an approved page

For automatic discovery, add the path to `PORTFOLIO_SOURCE_EXCLUDE_PATHS`. For curated sources, remove the page from the path list or manifest. Rebuild and check `/setup` and the same question and citation. Hosted rejects snapshots built for a different site or source configuration. If you need an immediate takedown, disable access to the assistant at your hosting boundary and remove its embed. Setting `PORTFOLIO_HOSTED_ENABLED=0` and redeploying disables the current chat and embed. Protect or remove previously deployed versions containing the old snapshot and verify that their URLs cannot serve the withdrawn data.

## Protect requests and model spending

Start with excerpts if you want to preview the assistant before connecting a provider. Excerpts need no provider or database credentials.

| Level | Protection and impact |
| --- | --- |
| **Required** | Keep the provider key in the private server runtime, separated from the source-capture build. Only people who administer the deployment should configure it. Keep the HTTPS origin and runtime access checks in place. The app bounds request size, rate limits model starts to five per minute and permits up to two active model calls per process. |
| **Recommended** | Use a dedicated provider key with narrow permissions. For public traffic, apply an edge per-IP rate limit and configure provider spending controls or alerts. Public callers can exhaust an instance's local capacity. Distributed traffic can still incur charges. Verify how and when your provider enforces a spending limit, since some budgets only send alerts. |
| **Optional** | Enable a shared quota to count calls across instances. Supabase and PostgreSQL quota can also reserve estimated cost before calls. Without a shared quota, limits apply to each process and reset on restart. Without a reservation budget, this app has no daily dollar cap. The provider dashboard tracks actual charges. Supabase question logging and deployment automation are separate opt-ins. |

[Limit public chat requests](#limit-public-chat-requests) · [Hosted model setup](../README.md#ai-model-setup) · [Model Studio budget management](https://www.alibabacloud.com/help/en/model-studio/budget-management) · [OpenAI spend limits](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform)

| Quota backend | Setup and scope |
| --- | --- |
| Vercel Firewall SDK | For Hosted on Vercel production, set `PORTFOLIO_AI_QUOTA_BACKEND=vercel` in the runtime. Create a Firewall rule using the `@vercel/firewall` condition and Rate Limit ID `portfolio-ai-qwen`. Set a request window, count and Deny action, then publish the rule. Enable Vercel system environment variables and redeploy. The rule counts model calls in one shared bucket per region. |
| Supabase | For Next.js or Hosted, apply the quota migrations below and set `PORTFOLIO_AI_QUOTA_SUPABASE_URL` and `PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY` in the server runtime. Configure both together. An incomplete connection stops model generation. Supabase enforces minute and daily limits and reserves against a daily budget. |
| Dedicated PostgreSQL login | For Hosted, set `PORTFOLIO_HOSTED_QUOTA_DATABASE_URL` at runtime with a TLS-verified connection to the same quota function. Omit both Supabase REST variables. The same minute, daily, and USD reservation limits apply. |

If `PORTFOLIO_AI_QUOTA_BACKEND` is unset, the presence of `PORTFOLIO_HOSTED_QUOTA_DATABASE_URL` selects PostgreSQL, even if the value is blank. Either scoped Supabase quota variable selects Supabase when PostgreSQL is absent. Configure a single database connection. Invalid or conflicting database settings prevent model calls and return cited excerpts when evidence exists. Omit the database variables or set `PORTFOLIO_AI_QUOTA_BACKEND=local` to use the built-in limits. Use `postgres` or `supabase` to select the corresponding database. When upgrading a Vercel SDK quota installation, set `vercel` to keep using its existing Firewall rule.

For a shared Supabase project where Hosted exclusively serves the canonical quota, use the [optional quota role SQL](../supabase/hosted-quota-role.sql). It creates a role without a login, grants it access to the canonical reservation function, and revokes that function's grant from `service_role`. Preserve the legacy function's privileges and confirm both directions before cutover. Enable login and set a strong credential privately with your database administration tool. Set a connection string from the project dashboard with the dedicated username, using the project-qualified username on Supabase's shared pooler. If required, download the CA certificate from the database settings and pass the PEM as `PORTFOLIO_HOSTED_QUOTA_DATABASE_CA`. The adapter verifies the server TLS certificate and does not use named prepared statements. [Supabase PostgreSQL connections](https://supabase.com/docs/guides/database/connecting-to-postgres)

For a new Supabase installation, apply the [quota schema](../supabase/migrations/202611100001_portfolio_ai_analytics.sql), the [quota permissions migration](../supabase/migrations/202611290001_portfolio_ai_quota_grants.sql), and the [name migration](../supabase/migrations/202611300001_portfolio_ai_analytics_rename.sql) in that order. The service role inserts into `portfolio_ai_events` and reserves quota through `portfolio_ai_reserve_quota`, which updates `portfolio_ai_quota`.

The Supabase migration enables row-level security and limits application grants. Set `PORTFOLIO_AI_QUOTA_PER_MINUTE`, `PORTFOLIO_AI_QUOTA_PER_DAY`, `PORTFOLIO_AI_DAILY_BUDGET_USD`, `PORTFOLIO_AI_INPUT_USD_PER_MILLION` and `PORTFOLIO_AI_OUTPUT_USD_PER_MILLION`. Use conservative rates for the highest possible input tier. Each call reserves against a conservative estimate of 100,000 input and 700 output tokens. The reservation ledger tracks estimated budget. The provider dashboard tracks usage and charges.

With a shared quota configured, Hosted and native generation check it before making the provider call. Failed or cancelled calls can consume reservations. Safety refusals, clarifications and insufficient-evidence replies return before reservation. Local model preview uses the provider directly without the shared quota.

Hosted answers with a cited excerpt when usable evidence exists and model quota or generation fails. Native Next.js responds with `429` for an exhausted model quota and `503` when the quota service is unavailable. Set `PORTFOLIO_AI_TIMING=1` to distinguish a model reply from an excerpt and see the fallback reason. [Verify optional model replies](evaluation.md#verify-optional-model-replies)

Set `PORTFOLIO_AI_PROVIDER=qwen` and `QWEN_API_KEY` for Qwen. The default is the Singapore Model Studio endpoint and `qwen3.7-flash`. Use a key for the same region as the endpoint. To choose another region or model, set `QWEN_BASE_URL` ending in `/compatible-mode/v1` and optionally `QWEN_MODEL`. Use `QWEN_JSON_MODE=object` for `qwen3.7-flash` or `schema` for an endpoint and model that accept structured output schemas. For OpenAI, set `PORTFOLIO_AI_PROVIDER=openai` and `OPENAI_API_KEY`. It defaults to `gpt-4o-mini` and supports `PORTFOLIO_AI_MODEL` as an override. To use AI Gateway, set `PORTFOLIO_AI_PROVIDER=gateway`, `AI_GATEWAY_API_KEY`, and `PORTFOLIO_AI_MODEL`. For another model on a native public deployment, add its `provider/model` to `allowedPublicModels`. [Model Studio base URLs](https://www.alibabacloud.com/help/en/model-studio/base-url)

Tell visitors that generated replies send their question and selected public evidence to the chosen provider. For the native Next.js integration, also disclose that recent conversation turns included in the request are sent with the question.

### Custom OpenAI-compatible provider

For Hosted, use the guided `--provider custom` option or set `PORTFOLIO_HOSTED_MODEL=1`, `PORTFOLIO_AI_PROVIDER=custom`, `PORTFOLIO_AI_CUSTOM_BASE_URL`, `PORTFOLIO_AI_MODEL` and `PORTFOLIO_AI_CUSTOM_API_KEY` in the private runtime. Keep the provider key out of the Base URL and Model ID fields. Prefer a dedicated key with narrow permissions.

Use a trusted public HTTPS hostname that resolves to public IPv4 addresses. Use the default HTTPS port (443) and the provider's API base path that precedes `/chat/completions`. The selected model must accept Chat Completions requests with structured JSON Schema output. Hosted validates the outbound destination for Custom and overridden Qwen endpoints. A rejected endpoint or generation failure can return a cited excerpt when evidence is available. The chosen provider receives its key, the visitor's question and selected public evidence. Review the endpoint's data handling before enabling it for visitors.

### Upgrade existing Supabase quota and analytics

Apply the [name migration](../supabase/migrations/202611300001_portfolio_ai_analytics_rename.sql) before deploying the updated server. If the database has the original schema and is missing `202611290001`, apply the [quota permissions migration](../supabase/migrations/202611290001_portfolio_ai_quota_grants.sql) first. Repeat the steps for each project if quota and analytics use separate Supabase projects.

The migration renames the tables and reservation function in one transaction. It preserves event rows, quota counters, ownership, grants and row-level security. If the database has a mix of old and new objects, the migration stops before changing them. Supabase CLI installations retain the original migration timestamps. Keep a single SQL file per timestamp in your checkout so the CLI can apply the pending migrations in order. [Supabase migration history](https://supabase.com/docs/guides/deployment/database-migrations)

Coordinate the rename and redeploy in one maintenance window. Previous deployments still call the old names. If you need the assistant available during the cutover, use excerpt mode and pause analytics until the upgraded server is ready.

## Control access to the native Next.js integration

Local browser access requires the loopback-bound dev script and `PORTFOLIO_AI_LOCAL_DEV=1`. Keep the optional evaluation bearer token of at least 32 characters on the server. Public deployment requires `PORTFOLIO_AI_PUBLIC_ENABLED=1`, an exact HTTPS `PORTFOLIO_AI_PUBLIC_ORIGIN` and the configured abuse controls. Use the origin check for browser traffic and apply authentication or edge controls where your deployment needs them.

Supply production model and database credentials only to the running Native server. The Native publisher and Next.js can read dotenv files and inherited environment variables during the build. Use an isolated build workspace and environment that contain only build settings. Treat `.env.local` created by `local --native` as a loopback-development file for disposable test keys and keep it out of the production build workspace. The browser's restricted environment protects the capture subprocess. Runtime credential isolation is configured at the host.

For Vercel Preview, use an isolated project and enable platform Deployment Protection before enabling `PORTFOLIO_AI_PROTECTED_PREVIEW=1`. Verify unauthenticated requests to the actual preview URL and aliases are denied, then verify origin validation and cited excerpts. Atlas adds basic response headers in its Next config. Chat and click requests also use an origin-only referrer so protected page paths and queries stay out of their referrer headers.

Set `PORTFOLIO_AI_ANALYTICS=1` and provide dedicated `PORTFOLIO_AI_ANALYTICS_SUPABASE_URL` and `PORTFOLIO_AI_ANALYTICS_SUPABASE_SECRET_KEY` to opt in to native session and event metadata. These events record counts and outcomes without raw questions and answers. Add the optional click endpoint to the panel config only when you want to send click events. `PORTFOLIO_AI_TIMING=1` independently logs latency and token counts.

## Limit public chat requests

Apply per-IP rate limits on the assistant deployment that receives chat requests. For the Hosted assistant on Vercel, open **Firewall → Configure → New Rule** and match **Request Path** `/api/preview`, **Method** `POST`, and **Environment** `Production`. Select **Rate Limit** with **IP** as the key and start with **5 requests per 60-second fixed window** and a **429** response. Publish the rule and review its matches in Firewall. On other hosts, configure the equivalent rule at your edge or reverse proxy for the route that receives questions. [Vercel rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting)

For a native installation, apply limits to your configured chat route and, if you enable analytics, to its click route. The example uses `/api/studio-assistant` and `/api/studio-assistant/click`.

On a single-rule Vercel plan, use the rule for per-IP protection. You can add Supabase or a dedicated PostgreSQL login separately if you need a shared model quota. If your project uses its rule for the `portfolio-ai-qwen` SDK backend, apply a per-IP limit at another edge you control. Check the current rule allowance for your plan. [Vercel plan limits](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting#limits) · [SDK counting keys](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting-sdk#custom-rate-limit-keys)

## Optional Hosted question logging

Question logging is off by default and works independently of model generation. To enable it, connect your Hosted assistant to a Supabase project you control. Each installation writes accepted questions and any replies, including excerpts, to its configured project. A dedicated chat project lets you manage log access and retention separately from your portfolio data. You can use the same database as quota by applying both sets of migrations, or configure a dedicated database connection. [Advanced logging configuration](advanced-setup.md#question-logging)

1. In your project's Supabase SQL Editor, apply the [question log migration](../supabase/migrations/202611260001_portfolio_ai_question_log.sql), then the [answer column migration](../supabase/migrations/202611260002_portfolio_ai_question_log_answer.sql). If you already log questions, apply only the answer migration before redeploying. The table uses row-level security and the server role can insert rows.
2. Set `PORTFOLIO_HOSTED_QUESTION_LOG=1`, `PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_URL`, and `PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_SECRET_KEY` in the assistant's production server runtime after the capture build. The logging credentials are separate from model quota configuration.
3. Redeploy and submit a fictional test question. In Supabase **Table Editor**, check the `question` and `answer` columns in `portfolio_ai_question_log`. Each row also stores the submission time, approved page path when available, and answer status. The answer is empty for historical records and errors that prevented a reply.

Before enabling logging, publish a privacy notice that tells visitors what you record, why, and how long you retain it. Restrict database access to people who need it, and set up the retention process below. The app masks common contact and credential patterns in both log fields. Free-form text can still contain personal information, so treat both columns as private. The provider receives a separate request when generation is enabled. Use synthetic questions in public examples. To stop collecting questions and replies, set `PORTFOLIO_HOSTED_QUESTION_LOG=0` and redeploy. Previously stored records are subject to your retention and deletion policy.

For automatic cleanup, enable Cron in your Supabase project's **Integrations → Cron**. From the project dashboard, create a SQL job named `portfolio-ai-question-log-retention` that runs daily, for example at `17 3 * * *`. Paste the [retention query](../supabase/question-log-retention.sql) and adjust the default `14 days` to match your site's retention period. Check **History** after the first run. Use the job's **Active** toggle to pause cleanup. Projects that prefer manual cleanup can use the same query in the SQL Editor. [Supabase Cron setup](https://supabase.com/docs/guides/cron/quickstart)
