# Advanced Hosted Setup

Start with [AI Model Setup](../README.md#ai-model-setup) to connect a provider. Use this optional workflow when you want GitHub Actions to stage and promote assistant deployments, refresh sources automatically, or deploy with shared Supabase quota or question logging. This workflow runs in your portfolio's GitHub repository and deploys the separate assistant project in your Vercel account. It uses Vercel CLI `68.0.0`.

## Qwen quick start

Use these steps for Qwen with the bundled GitHub workflow and a shared Supabase quota. Download and extract the [Source Kit release](https://github.com/vincentlow02/portfolio-ai-source-kit/releases) you want to install. Use the installer and workflow from that release. The workflow selects the corresponding Hosted runtime by default. The installer uses Node.js 24 and a [signed-in GitHub CLI](https://cli.github.com/manual/gh_auth_login).

If this is your first Portfolio AI setup, complete [Basic Setup](../README.md#basic-setup) and check an excerpt with a citation. For a trial, use a public test portfolio, a separate Vercel assistant project, and an authorized Supabase quota project. Check your Supabase project's availability before creating another one. This guide uses `qwen3.7-flash` with a Singapore Model Studio pay-as-you-go key. Review your provider's pricing and spending settings before sending a model test question. [Supabase Free project limits](https://supabase.com/docs/guides/platform/billing-on-supabase#free-plan) · [Model Studio API keys](https://www.alibabacloud.com/help/en/model-studio/get-api-key)

### 1. Identify the assistant and install the workflow

Have your portfolio's local GitHub checkout and the details for the **separate assistant project** ready. The tool finds the repository and default branch and reuses saved public settings. Use `--repo owner/repo` when checking GitHub settings from outside the portfolio checkout. If you use a site builder, you can use a separate GitHub repository initialized with a README. Clone it locally to install the workflow.

If you use a terminal, run the commands from your portfolio checkout and replace `/path/to/kit` with the Source Kit folder. Use the options for the information available to you.

| What you have | What to give the tool |
| --- | --- |
| An assistant checkout already linked to Vercel | `--assistant-dir` with its folder. The tool reads the Vercel team ID and project ID from the link. |
| The assistant project's public `*.vercel.app` address | `--assistant-url` with that address. The tool can look up the **portfolio website** on the assistant's public `/setup` page. Supply `--vercel-team` and `--vercel-project` from Vercel if they are missing in the plan. |
| The portfolio's public website address | `--portfolio-url` with the HTTPS origin when the plan is missing the address or the assistant's setup page is protected. |

For example, use this plan if you have a linked assistant checkout and already know the portfolio address.

```sh
node "/path/to/kit/scripts/setup-ai-model.mjs" plan --assistant-dir "/path/to/assistant-checkout" --portfolio-url https://your-portfolio.example
```

Install the workflow in the confirmed GitHub checkout.

```sh
node "/path/to/kit/scripts/setup-ai-model.mjs" install
```

Review and publish the workflow on the repository's default branch. `install --upgrade` updates a recognized older template locally. If you keep a custom workflow, review the changes and use GitHub Actions for manual configuration and staging. The automatic stage command requires the current Kit template. If the current assistant already auto-promotes, run `configure --apply --pause` before applying a database migration or publishing an upgrade. [Prepare the Vercel project](#prepare-the-assistant-project) · [Existing installations](#maintain-an-existing-installation)

### 2. Connect Qwen and Supabase

If a Supabase quota project already serves your assistant, reuse it. Generate the read-only query with `quota-sql inspect` and run it in the project's **SQL Editor**. If it reports `current` and the grants are in place, continue to GitHub Secrets. For `legacy` or `mixed_or_incomplete`, follow the [existing installation steps](#maintain-an-existing-installation). In a `fresh` project, generate the setup SQL with the following command and run it once in **SQL Editor**.

```sh
node "/path/to/kit/scripts/setup-ai-model.mjs" quota-sql > portfolio-ai-quota.sql
```

Open the GitHub **Actions Secrets** link shown by the plan. If a private repository returns 404, switch the browser to the account that can manage its Actions secrets and reopen the link. Enter missing credentials directly in GitHub. Create a Singapore Model Studio pay-as-you-go key for this assistant, with **Custom → Access Model Scope** restricted to `qwen3.7-flash`. [Create a Model Studio key](https://www.alibabacloud.com/help/en/model-studio/get-api-key)

| Secret name | What goes in GitHub |
| --- | --- |
| `VERCEL_TOKEN` | An access token scoped to the assistant's owning team |
| `QWEN_API_KEY` | The Singapore Model Studio pay-as-you-go key |
| `PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY` | The quota project's server-side key |

In Vercel, check **Settings → Deployment Protection** for the separate assistant project. If its generated URLs require sign-in or a password, create a project-specific **Protection Bypass for Automation** credential and add it as `ASSISTANT_VERCEL_AUTOMATION_BYPASS_SECRET` in the same GitHub repository before staging. Leave Deployment Protection enabled. Use a signed-in Vercel browser session when testing the staged assistant yourself. [Protection Bypass for Automation](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation)

Give the installer the Supabase project's **API URL**, such as `https://your-project.supabase.co`. Reuse the target options from your first plan. Once the reviewed workflow is on the default branch, confirm the repository and assistant in the plan and apply it. The installer saves public settings in GitHub Variables and pauses automatic promotion before changes. Use `--model on` when your secrets are ready.

```sh
node "/path/to/kit/scripts/setup-ai-model.mjs" plan --model on --quota-url https://your-project.supabase.co
node "/path/to/kit/scripts/setup-ai-model.mjs" configure --apply --model on --quota-url https://your-project.supabase.co
```

Add `--assistant-dir` or the `--vercel-team` and `--vercel-project` dashboard IDs, plus `--assistant-url` or `--portfolio-url`, if the plan shows those target details are missing. If your assistant already uses Smarter Search or configured source paths, carry those settings into the corresponding GitHub Variables so staging uses the same search mode and pages. [Optional workflow variables](#copy-and-configure-the-workflow)

The Qwen defaults allow **3 calls per minute**, **15 per UTC day**, and **$0.50 per UTC day in estimated reservations**. The workspace's actual charges and provider spending controls are managed in Model Studio. [Model pricing](https://www.alibabacloud.com/help/en/model-studio/qwen3-7-flash) · [Advanced models and cost settings](#generated-answers)

### 3. Stage, test, and promote

```sh
node "/path/to/kit/scripts/setup-ai-model.mjs" check
node "/path/to/kit/scripts/setup-ai-model.mjs" stage
```

`check` reads saved settings, secret names, and the published workflow. `stage` starts a GitHub Actions run on the default branch. It reports the verified candidate URL or tells you which setting to fix. Use `verify --run RUN_ID` to resume checking that run. [Deployment Protection setup](#stage-and-verify-the-first-deployment)

The bundled workflow checks the Supabase quota function without reserving quota. Open the candidate URL and verify the portfolio address and source list on `/setup`. Follow **AI-Generated Answers** and confirm the page shows **Qwen** and `qwen3.7-flash`. These checks do not send a model request. Apply the [per-IP Firewall rule](security.md#limit-public-chat-requests).

When you are ready to make a provider call, ask about one specific fact stated in a listed source. Open the answer's citation and confirm the passage. For a dedicated quota test, stage with `PORTFOLIO_AI_QUOTA_PER_DAY=1` and `PORTFOLIO_AI_TIMING=1` and start in a fresh UTC quota window. Send the same question again in a new conversation. The first request should record `answerMode: model` and `answerStatus: answered` in Vercel runtime logs. The second should return a cited excerpt and record `fallbackReason: quota_denied`. Follow the [staged verification and promotion steps](#stage-and-verify-the-first-deployment) when you are ready to change your live assistant.

### Maintain an existing installation

1. Run `plan` to compare saved settings and the local and published workflow. Use `install --upgrade` for an exact match to a supported older Kit workflow, then review and publish the change. Use the [current workflow template](../examples/deploy-portfolio-ai-advanced.yml) to review a custom workflow.
2. Use `plan --set PORTFOLIO_AI_QUOTA_PER_DAY=10` to preview a model or quota change, then use the same option with `configure --apply`. Repeat `--set` for the public model, quota, timing, or verified source revision variables you intend to update. Use `--model off` to plan and deploy a switch back to cited excerpts. If question logging had been using the quota connection, configure its own URL and server key first. Extra operators should avoid editing the same Variables during an apply. If a write is interrupted, rerun `plan` to see what was saved, then retry.
3. When changing credentials, let any active workflow finish, run `configure --apply --pause`, and rotate the named Secrets directly in GitHub. When moving to a different quota project, check the new schema and update its Actions API URL and matching server key together before staging again. Run `check` and `stage` again. Re-enable automatic promotion only after verifying and promoting the new stage.
4. For a potentially older quota schema, run `quota-sql inspect` and execute that read-only query in Supabase **SQL Editor**. For `fresh`, generate `quota-sql`. For `legacy`, generate `quota-sql upgrade` and coordinate the database and runtime cutover. For `current`, review the existing grants before changing them. For `mixed_or_incomplete`, review the affected project before applying migrations. The upgrade uses the existing permissions and rename migrations in one transaction and preserves recorded usage. [Database upgrade and runtime cutover](security.md#upgrade-existing-supabase-quota-and-analytics)

If you are setting up entirely in the browser, use the same Vercel preparation, the [manual workflow variables](#copy-and-configure-the-workflow), and the [Supabase quota migrations](security.md#protect-requests-and-model-spending).

## Qwen quick start

Open **AI-generated Answers** from your assistant's `/setup` page. Download and extract the [v1.2.9 setup package](https://github.com/vincentlow02/portfolio-ai-source-kit/releases/download/v1.2.9/portfolio-ai-source-v1.2.9.zip). Use the guide, installer, and workflow from that package. The workflow selects the corresponding Hosted runtime by default. Codex can run the installer with Node.js 24 and a [signed-in GitHub CLI](https://cli.github.com/manual/gh_auth_login). Use the [Codex prompt below](#use-codex-or-chatgpt) or follow the terminal steps.

If this is your first Portfolio AI setup, complete [Basic Setup](../README.md#basic-setup) and check an excerpt with a citation. For a trial, use a public test portfolio, a separate Vercel assistant project, and an authorized Supabase quota project. Check your Supabase project's availability before creating another one. This guide uses `qwen3.7-flash` with a Singapore Model Studio pay-as-you-go key. Review your provider's pricing and spending settings before sending a model test question. [Supabase Free project limits](https://supabase.com/docs/guides/platform/billing-on-supabase#free-plan) · [Model Studio API keys](https://www.alibabacloud.com/help/en/model-studio/get-api-key)

If you are using an earlier assistant without the **AI-Generated Answers** page, follow this guide from the release ZIP and open that page on the resulting candidate.

### 1. Identify the assistant and install the workflow

Give Codex your portfolio's local GitHub checkout and the details you have for the **separate assistant project**. The tool finds the repository and default branch and reuses saved public settings. Use `--repo owner/repo` when checking GitHub settings from outside the portfolio checkout. If you use a site builder, you can use a separate GitHub repository initialized with a README. Clone it locally to install the workflow.

If you use a terminal, run the commands from your portfolio checkout and replace `/path/to/kit` with the Source Kit folder. Use the options for the information available to you.

| What you have | What to give the tool |
| --- | --- |
| An assistant checkout already linked to Vercel | `--assistant-dir` with its folder. The tool reads the Vercel team ID and project ID from the link. |
| The assistant project's public `*.vercel.app` address | `--assistant-url` with that address. The tool can look up the **portfolio website** on the assistant's public `/setup` page. Supply `--vercel-team` and `--vercel-project` from Vercel if they are missing in the plan. |
| The portfolio's public website address | `--portfolio-url` with the HTTPS origin when the plan is missing the address or the assistant's setup page is protected. |

For example, use this plan if you have a linked assistant checkout and already know the portfolio address.

```sh
node "/path/to/kit/scripts/setup-ai-model.mjs" plan --assistant-dir "/path/to/assistant-checkout" --portfolio-url https://your-portfolio.example
```

Install the workflow in the confirmed GitHub checkout.

```sh
node "/path/to/kit/scripts/setup-ai-model.mjs" install
```

Review and publish the workflow on the repository's default branch. `install --upgrade` updates a recognized older template locally. If you keep a custom workflow, review the changes and use GitHub Actions for manual configuration and staging. The automatic stage command requires the current Kit template. If the current assistant already auto-promotes, run `configure --apply --pause` before applying a database migration or publishing an upgrade. [Prepare the Vercel project](#prepare-the-assistant-project) · [Existing installations](#maintain-an-existing-installation)

### 2. Connect Qwen and Supabase

If a Supabase quota project already serves your assistant, reuse it. Ask Codex to prepare the read-only `quota-sql inspect` query and run it in the project's **SQL Editor**. If it reports `current` and the grants are in place, continue to GitHub Secrets. For `legacy` or `mixed_or_incomplete`, follow the [existing installation steps](#maintain-an-existing-installation). In a `fresh` project, run the generated setup SQL once in **SQL Editor**. Codex can prepare the file, or you can run this command.

```sh
node "/path/to/kit/scripts/setup-ai-model.mjs" quota-sql > portfolio-ai-quota.sql
```

Open the GitHub **Actions Secrets** link shown by the plan. If a private repository returns 404, switch the browser to the account that can manage its Actions secrets and reopen the link. Enter missing credentials directly in GitHub. Create a Singapore Model Studio pay-as-you-go key for this assistant, with **Custom → Access Model Scope** restricted to `qwen3.7-flash`. [Create a Model Studio key](https://www.alibabacloud.com/help/en/model-studio/get-api-key)

| Secret name | What goes in GitHub |
| --- | --- |
| `VERCEL_TOKEN` | An access token scoped to the assistant's owning team |
| `QWEN_API_KEY` | The Singapore Model Studio pay-as-you-go key |
| `PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY` | The quota project's server-side key |

In Vercel, check **Settings → Deployment Protection** for the separate assistant project. If its generated URLs require sign-in or a password, create a project-specific **Protection Bypass for Automation** credential and add it as `ASSISTANT_VERCEL_AUTOMATION_BYPASS_SECRET` in the same GitHub repository before staging. Leave Deployment Protection enabled. Use a signed-in Vercel browser session when testing the staged assistant yourself. [Protection Bypass for Automation](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation)

Give the installer the Supabase project's **API URL**, such as `https://your-project.supabase.co`. Reuse the target options from your first plan. Once the reviewed workflow is on the default branch, confirm the repository and assistant in the plan and apply it. The installer saves public settings in GitHub Variables and pauses automatic promotion before changes. Use `--model on` when your secrets are ready.

```sh
node "/path/to/kit/scripts/setup-ai-model.mjs" plan --model on --quota-url https://your-project.supabase.co
node "/path/to/kit/scripts/setup-ai-model.mjs" configure --apply --model on --quota-url https://your-project.supabase.co
```

Add `--assistant-dir` or the `--vercel-team` and `--vercel-project` dashboard IDs, plus `--assistant-url` or `--portfolio-url`, if the plan shows those target details are missing. If your assistant already uses Enhanced Search or configured source paths, carry those settings into the corresponding GitHub Variables so staging uses the same search mode and pages. [Optional workflow variables](#copy-and-configure-the-workflow)

The Qwen defaults allow **3 calls per minute**, **15 per UTC day**, and **$0.50 per UTC day in estimated reservations**. The workspace's actual charges and provider spending controls are managed in Model Studio. [Model pricing](https://www.alibabacloud.com/help/en/model-studio/qwen3-7-flash) · [Advanced models and cost settings](#generated-answers)

### 3. Stage, test, and promote

```sh
node "/path/to/kit/scripts/setup-ai-model.mjs" check
node "/path/to/kit/scripts/setup-ai-model.mjs" stage
```

`check` reads saved settings, secret names, and the published workflow. `stage` starts a GitHub Actions run on the default branch. It reports the verified candidate URL or tells you which setting to fix. Use `verify --run RUN_ID` to resume checking that run. [Deployment Protection setup](#stage-and-verify-the-first-deployment)

The bundled workflow checks the Supabase quota function without reserving quota. Open the candidate URL and verify the portfolio address and source list on `/setup`. Follow **AI-Generated Answers** and confirm the page shows **Qwen** and `qwen3.7-flash`. These checks do not send a model request. Apply the [per-IP Firewall rule](security.md#limit-public-chat-requests).

When you are ready to make a provider call, ask about one specific fact stated in a listed source. Open the answer's citation and confirm the passage. For a dedicated quota test, stage with `PORTFOLIO_AI_QUOTA_PER_DAY=1` and `PORTFOLIO_AI_TIMING=1` and start in a fresh UTC quota window. Send the same question again in a new conversation. The first request should record `answerMode: model` and `answerStatus: answered` in Vercel runtime logs. The second should return a cited excerpt and record `fallbackReason: quota_denied`. Follow the [staged verification and promotion steps](#stage-and-verify-the-first-deployment) when you are ready to change your live assistant.

### Use Codex or ChatGPT

Copy the prompt into Codex with access to the Kit and portfolio folders. In ChatGPT, use it for a walkthrough and perform the tool steps in your terminal.

```text
Set up Qwen AI-generated answers for my existing Hosted Portfolio AI assistant using the Qwen quick start in docs/advanced-setup.md.

Run scripts/setup-ai-model.mjs plan against my portfolio checkout. Use its GitHub and Vercel discovery and the saved settings. Tell me only what public target information is missing. Guide me to enter missing secrets directly in GitHub Actions. Check the Supabase schema before preparing any migration. Check Vercel Deployment Protection early and use the project-specific automation credential if it is already set. Handle the local workflow install or recognized upgrade and show me the result. Preserve custom workflows and existing source selection.

Use the GitHub repository and assistant project I authorize. Once the reviewed workflow is on the default branch, apply its public settings with configure --apply and --model on. When the quota schema is ready, run check and stage within my authorization. Report the verified URL or the specific diagnosis and walk me through checking the answer and its citation before I promote it in Vercel. Keep secret values out of chat and commands.
```

### Maintain an existing installation

1. Run `plan` to compare saved settings and the local and published workflow. Use `install --upgrade` for an exact match to a supported older Kit workflow, then review and publish the change. Use the [current workflow template](../examples/deploy-portfolio-ai-advanced.yml) to review a custom workflow.
2. Use `plan --set PORTFOLIO_AI_QUOTA_PER_DAY=10` to preview a model or quota change, then use the same option with `configure --apply`. Repeat `--set` for the public model, quota, timing, or verified source revision variables you intend to update. Use `--model off` to plan and deploy a switch back to cited excerpts. If question logging had been using the quota connection, configure its own URL and server key first. Extra operators should avoid editing the same Variables during an apply. If a write is interrupted, rerun `plan` to see what was saved, then retry.
3. When changing credentials, let any active workflow finish, run `configure --apply --pause`, and rotate the named Secrets directly in GitHub. When moving to a different quota project, check the new schema and update its Actions API URL and matching server key together before staging again. Run `check` and `stage` again. Re-enable automatic promotion only after verifying and promoting the new stage.
4. For a potentially older quota schema, run `quota-sql inspect` and execute that read-only query in Supabase **SQL Editor**. For `fresh`, generate `quota-sql`. For `legacy`, generate `quota-sql upgrade` and coordinate the database and runtime cutover. For `current`, review the existing grants before changing them. For `mixed_or_incomplete`, review the affected project before applying migrations. The upgrade uses the existing permissions and rename migrations in one transaction and preserves recorded usage. [Database upgrade and runtime cutover](security.md#upgrade-existing-supabase-quota-and-analytics)

If you are setting up entirely in the browser, use the same Vercel preparation, the [manual workflow variables](#copy-and-configure-the-workflow), and the [Supabase quota migrations](security.md#protect-requests-and-model-spending).

## Prepare the assistant project

1. On the intended assistant, verify that `/setup` lists the expected pages and that the preview gives an excerpt with a citation. For an isolated trial, use the test portfolio and the separate assistant you prepared with [Basic Setup](../README.md#basic-setup).
2. In the assistant project, use the Next.js preset, Node.js 24, and the Kit's build and install commands. Enable **Automatically expose System Environment Variables**. Remove any model or database keys from project or team variables inherited by the build, including entries scoped to Production. Store the keys only in GitHub Secrets. [Vercel system variables](https://vercel.com/docs/environment-variables/system-environment-variables) · [Build and runtime isolation](security.md#isolate-builds-and-runtime-credentials)
3. In the assistant project, copy the Project ID from **Settings → General**. Get the owning scope's ID from the Vercel team settings. Create a Vercel access token scoped to the assistant's owning team, and use a token lifetime you can manage. [Project ID](https://vercel.com/docs/project-configuration/general-settings#project-id) · [Team ID](https://vercel.com/docs/accounts#find-your-team-id) · [Access tokens](https://vercel.com/account/settings/tokens)

If you added the assistant as an empty Vercel project, check **Settings → Build and Deployment → Framework Preset** before its first deploy. The **Other** preset looks for a `public` output directory and can fail even after Next.js compiles. Select **Next.js**, save, and redeploy. [Vercel framework preset](https://vercel.com/docs/project-configuration/build-settings#framework-preset)

## Copy and configure the workflow

[Prepare the assistant project](#prepare-the-assistant-project), then copy `examples/deploy-portfolio-ai-advanced.yml` from the extracted release package to `.github/workflows/deploy-portfolio-ai-advanced.yml` on your **portfolio repository's default branch**. The release package includes the workflow with its runtime revision. Use a branch you control and restrict changes to the workflow, since it can deploy and uses your repository's secrets.

In the portfolio repository, go to **Settings → Secrets and variables → Actions**. Add non-sensitive settings under **Variables** and credentials under **Secrets**. Set the common configuration, then add only the inputs for your enabled features. [GitHub Variables](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables) · [GitHub Secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets)

| Kind | Name | Value |
| --- | --- | --- |
| Variable | `ASSISTANT_VERCEL_ORG_ID` | ID of the Vercel team that owns the assistant |
| Variable | `ASSISTANT_VERCEL_PROJECT_ID` | Project ID of the separate Vercel **assistant** project |
| Variable | `PORTFOLIO_SITE_ORIGIN` | Exact public HTTPS portfolio origin, such as `https://portfolio.example.com` |
| Secret | `VERCEL_TOKEN` | Vercel access token with deployment access to the assistant project |
| Variable, optional | `PORTFOLIO_RETRIEVAL_MODE` | `keyword` by default, or `hybrid` |
| Variable, optional | `PORTFOLIO_AI_TIMING` | Set to `1` to log timing, answer mode, and fallback reasons during testing |
| Variable, optional | `PORTFOLIO_SOURCE_PATHS` or `PORTFOLIO_SOURCE_EXCLUDE_PATHS` | An exact source list, or exclusions for automatic discovery. See [source selection](integration.md#knowledge-sources). |
| Variable, optional | `PORTFOLIO_AI_SOURCE_REVISION` | Full 40-character commit SHA from the canonical Source Kit. Leave blank to use the runtime pinned by the workflow from this release. Stage and test a verified SHA before using it on a live assistant. |

The workflow deploys an archive of the pinned Kit source. For layouts that require a custom source manifest in the assistant checkout, see the [manual source configuration](integration.md#knowledge-sources).

### Choose features

| Features | Set these Variables | Additional configuration |
| --- | --- | --- |
| Excerpts only | Omit both feature flags or set both to `0` | None |
| Generated Answers only | `PORTFOLIO_HOSTED_MODEL=1` | Provider and Supabase quota |
| Question Logging only | `PORTFOLIO_HOSTED_QUESTION_LOG=1` | Supabase question log |
| Both | Set both flags to `1` | Provider and Supabase quota, plus the question log in the same project or a separate project |

#### Generated Answers

With `PORTFOLIO_HOSTED_MODEL=1`, the workflow selects Qwen by default. Set the Variable `PORTFOLIO_AI_PROVIDER` to `openai` or `gateway` to use a different provider. Use a model that supports text generation and the structured output required by its provider mode. Check model availability and pricing with your provider and validate your chosen model on a staged deployment.

| Provider | Required Variables and Secrets | Optional Variables |
| --- | --- | --- |
| Qwen (`qwen`) | `QWEN_API_KEY` Secret | `QWEN_BASE_URL` defaults to `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` for Singapore. Use the endpoint for your key's region, ending in `/compatible-mode/v1`. `QWEN_MODEL` defaults to `qwen3.7-flash` and `QWEN_JSON_MODE` to `object`. Set `schema` only with a compatible model and endpoint. Where the model supports it, use `QWEN_ENABLE_THINKING` to control thinking. |
| OpenAI (`openai`) | `OPENAI_API_KEY` Secret | `PORTFOLIO_AI_MODEL` defaults to `gpt-4o-mini` |
| Vercel AI Gateway (`gateway`) | `AI_GATEWAY_API_KEY` Secret | `PORTFOLIO_AI_MODEL` defaults to `openai/gpt-4o-mini`. Use a Gateway model ID in `provider/model` form. |

Use a Qwen pay-as-you-go API key that matches the selected region. The reference deployment verified Qwen with `qwen3.7-flash` and JSON object mode. Other model IDs can work with compatible endpoints and output support. [Model Studio base URLs](https://www.alibabacloud.com/help/en/model-studio/base-url) · [Provider and quota details](security.md#protect-requests-and-model-spending)

In a Supabase project you control, [apply the quota migrations](security.md#protect-requests-and-model-spending). For an existing installation, check which migrations are pending and plan the database and server cutover together. [Upgrade existing Supabase quota and analytics](security.md#upgrade-existing-supabase-quota-and-analytics)

The workflow supplies starter values for the five quota and cost variables when using the recommended Singapore endpoint with `qwen3.7-flash` and thinking disabled. You can override any of them. Set all five explicitly for a custom Qwen endpoint or model, Qwen with thinking enabled, OpenAI, or Vercel AI Gateway.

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
