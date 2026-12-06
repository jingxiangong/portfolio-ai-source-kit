# Evaluation and troubleshooting

## Run local checks

From the Kit checkout, use Node 24 and Chromium. The suites use fictional portfolios and mock providers for model, quota and logging tests. The Atlas and Registry tests install and build separate host projects, which can take longer than setting up one portfolio.

```sh
npm ci
npm run test:offline
npm run test:integration
node --import tsx scripts/test-hosted-integration.mts
node scripts/test-registry-install.mjs --local
```

Atlas verifies the native production API and browser interactions, including authorization, protected content exclusion, selection, citations and cancellation. The Hosted test builds both retrieval modes and exercises fallback behavior. The local Registry test builds the item and installs it into two independent Next.js hosts.

## Prepare a stable release

1. Review the candidate source, release artifacts and Git history reachable from public branches and tags. Check for credentials, private paths, unpublished portfolio material, generated corpora and visitor logs. The distribution and ZIP audits cover the selected source tree. Rotate any credentials found in public history.
2. Record the candidate's full SHA and check the verification run on push or manual dispatch. The workflow tests PostgreSQL quota and logging, runs the application suites from the verified ZIP, and installs the GitHub Registry item at the published SHA into two clean hosts. Pull requests test the local Registry item. To verify the published item separately, set `GITHUB_REPOSITORY=vincentlow02/portfolio-ai-source-kit` and set `PORTFOLIO_AI_REGISTRY_REF` to the full public SHA. Run the same Registry script without `--local`. [Verify source kit](https://github.com/vincentlow02/portfolio-ai-source-kit/actions/workflows/verify.yml)
3. Ask a site owner to follow the Hosted quick start against their existing portfolio with a clean deployment of the candidate SHA and `PORTFOLIO_HOSTED_MODEL=0`. Record time spent configuring the Kit and time spent waiting for installation and build. Note any step that needed help. On desktop and mobile, open the embedded chat, ask about an approved page and follow the citation to the exact passage. Try a related-section follow-up and a question with no published evidence. Confirm that updating a public fact and rebuilding updates the cited answer.
4. Verify any model-enabled profile advertised in the release using the [model checks below](#verify-optional-model-replies). Use isolated credentials and quota settings for this test.
5. Before tagging, verify that the registry homepage points to the canonical public repository and rerun the checks on the candidate commit. Include copyable shadcn instructions with the published repository and tag or full SHA, the Hosted setup at that ref, and an upgrade link.

[Basic Setup](../README.md#basic-setup) · [Upgrade a customized installation](integration.md#upgrade-a-customized-installation)

### Hosted acceptance on an existing portfolio

Use an assistant test project connected to the release candidate branch. Check the SHA on the deployment before enabling the embed on the site. For the first install, use the site's homepage and one public project page. Select Standard Search (Keyword Search) with `PORTFOLIO_RETRIEVAL_MODE=keyword` and set `PORTFOLIO_HOSTED_MODEL=0`.

| Check | Pass condition |
| --- | --- |
| Source capture | The build lists the approved URLs and finds passages for each. |
| Cited answer | A specific, published fact is correct and **Sources** opens the passage that supports it. A question about an unpublished fact shows insufficient information without a citation. |
| Visitor wording | Have the site owner rephrase the known question without copying the page. If visitors use another language, try that too. Record which questions found the right passage. If Standard Search misses an important question, rebuild with Enhanced Search (Hybrid Search) and repeat it before choosing a retrieval mode. |
| Embed | The launcher, question field and source links work in desktop and mobile browsers on the real portfolio. A related-section follow-up opens the matching section. |
| Refresh | Change a public test fact, rebuild the assistant, and ask the same question. Its answer and citation reflect the update. |

Record the candidate SHA, site type, approved pages, questions, citation URLs and times for setup and build. Keep the test record outside the published source tree if it includes visitor or unpublished material.

### Audit an optional source ZIP

Use Python 3.11 or newer and a Git checkout at the verified commit. If you publish an archive, record and publish the SHA-256 reported by the audit. When verifying a download, compare its hash against the published checksum.

```sh
git -c core.autocrlf=false archive --format=zip --output=source.zip HEAD
python3 scripts/audit-release-zip.py source.zip --commit HEAD
python3 scripts/test-audit-release-zip.py source.zip HEAD
```

The audit compares every file and byte with the selected Git tree, checks archive layout, notices, candidate secrets and links, and prints the SHA-256. To verify a published archive, run `audit-release-zip.py` with `--commit` set to its release tag or SHA and `--sha256` set to the published checksum. The historical v1.0.0 ZIP has a separate `--allow-legacy-crlf` compatibility option.

## Verify optional model replies

1. Agree on the test call count and spend. Check the provider's regional prices and billing controls. For Supabase quota, use a dedicated test database.
2. Enable `PORTFOLIO_AI_TIMING=1` and ask a specific question with a known source. Confirm `answerMode: model`, a matching provider call, and a citation that supports the answer. Record elapsed time and token usage. A project list, insufficient-evidence reply or related-section follow-up can be answered without a model call.
3. If you enabled shared quota, set a limit of one call per window in the isolated deployment. Ask two supported questions in a fresh quota window. Check that Hosted still answers with a cited excerpt when quota is exhausted, logs `fallbackReason: quota_denied`, and leaves the provider call count unchanged on the blocked request. For native Next.js, verify HTTP `429` on exhausted quota and `503` on quota service failure. Use the mock runtime tests to exercise the built-in process limits without incurring provider charges.
4. Verify at least one unanswerable question and confirm it has no invented claims or citations. Check project comparisons, personal-role attribution and the languages you support against the cited passages.

[Model and traffic protection](security.md)

## Evaluate and troubleshoot answers

| Symptom | Check |
| --- | --- |
| Build rejects content | Verify the declared source is visible anonymously, indexed, has the declared language and a unique anchor; dynamic MDX should use the rendered adapter. |
| Chat returns 401 or 403 | Check local loopback mode, evaluation bearer authorization, public origin settings and upstream Preview protection. |
| Chat returns 429 or 503 | Check process throttles and the provider configuration. If shared quota is enabled, check its configuration, connectivity and usage. |
| Hosted returns an excerpt unexpectedly | With `PORTFOLIO_AI_TIMING=1`, check `answerMode` and `fallbackReason` in the `portfolio_ai_timing` event. Check the edge firewall separately for requests it blocked before reaching the assistant. |
| Next.js chat returns 502 | Rebuild the app and corpus together and check output tracing and the build ID. For generated replies, verify that the provider supports the configured structured-output mode. |
| Local preview shows that the assistant is temporarily unavailable | Check the terminal running `preview:chat`. If you started it with `--model`, the terminal prints a brief description of provider errors. After changing `.env.local`, restart the service. |
| Local model preview displays an excerpt notice | The preview retrieved published evidence and used it when the model reply failed validation. Check the configured model and its structured-output settings. |
| Response has a valid citation but unsupported details | Compare each claim to the cited passage and check whether the source content, retrieval settings or validation need adjustment. |

Use synthetic questions and public sources in issue reports. [Security](security.md) · [Architecture](architecture.md)

## Maintenance backlog

- Enhanced Search retrieved more paraphrased questions in the release audit and sometimes cited a less relevant passage. Expand fixtures to track paraphrase coverage and citation relevance.
- Direct Windows Next.js builds can trace unused ONNX files in Standard Search. Check file tracing again when upgrading Next.js.
- Review the unused ESLint directive in the Atlas mock fixture and the npm compatibility warning for the ONNX install setting during routine tooling maintenance.
