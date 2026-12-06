# Integration guide

## Hosted setup

Start with [Basic Setup](../README.md#basic-setup) and use your existing published portfolio. The Kit builds a private snapshot in the separate assistant project from public pages on your site's origin.

- If discovery skips a page, open its direct URL in a private browser window. Check that it opens without a login or redirect, shows the relevant text in `<main>`, and is linked on your site or listed in your sitemap. Check `robots.txt`, indexing directives, and your source settings. Use the local discovery report to see why the reader skipped an individual path.
- If the widget does not open, check that `PORTFOLIO_SITE_ORIGIN` matches the browser address, including any `www` prefix. Verify that the site permits scripts and frames from the assistant origin and that visitors can access the assistant deployment.
- If an answer is missing or outdated, check **Your assistant's knowledge** on `/setup` for the expected path and update time. If available, open **Advanced knowledge details** to see the complete source list and saved content size. Publish your site changes first, then redeploy the assistant and verify the same question and citation.

## Install into an existing host

If you installed the Registry item, start at step 3. For a manual copy, start at step 1.

1. From the Kit checkout, run `node scripts/copy-portfolio-kit.mjs "/absolute/path/to/your-app"`. The host must already have `package.json`. The installer adds the same files as the registry, including `.portfolio-ai/SETUP.md`, and refuses to overwrite existing files. Keep the installed `PORTFOLIO_AI_LICENSE` notice.
2. Merge the dependencies and scripts from [`examples/atlas-portfolio/package.json`](../examples/atlas-portfolio/package.json) into your host. This example uses Node 24, Next 16 and React 19; verify compatibility if your stack differs. Do not replace your existing layout or lockfile. Run your package manager to update the lockfile.
3. Adapt the Atlas [server configuration](../examples/atlas-portfolio/portfolio-assistant.server.ts), [chat route](../examples/atlas-portfolio/app/api/studio-assistant/route.ts) and [click route](../examples/atlas-portfolio/app/api/studio-assistant/click/route.ts). Use the Node runtime and allow enough time for the 45-second provider deadline. Set `chatRoutes` and output tracing as in [Atlas's Next configuration](../examples/atlas-portfolio/next.config.ts).
4. Import `PortfolioChatPanel` from your installed `components/portfolio-chat/portfolio-chat-panel` in your root layout as in [Atlas](../examples/atlas-portfolio/app/layout.tsx). Set your own owner name, paths, endpoint, languages and suggestions. The panel takes only browser-safe options; keep database and model credentials on the server.
5. Create `portfolio-knowledge.config.ts` based on the [Atlas manifest](../examples/atlas-portfolio/portfolio-knowledge.config.ts). Set `scripts.build` in the host's `package.json` to `tsx scripts/portfolio-knowledge/publish.mts`. If your build has other preparation steps, keep them and replace the `next build` step with this command. The publisher runs the Next build and keeps it synchronized with the corpus and file tracing. Before building, merge `/.portfolio-knowledge/` into the application directory's `.gitignore`. From that directory, `git check-ignore .portfolio-knowledge/corpus.json` should print the corpus path. The snapshot can contain the names of excluded routes. Run `npm run build` before starting local chat, and rebuild when the approved sources change. Update `publishedPaths` in the panel when published routes change.
6. Copy the installed `.portfolio-ai/templates/.env.example` template to your host's `.env.local` and set `PORTFOLIO_AI_LOCAL_DEV=1`. Run `node scripts/portfolio-chat/dev-server.mjs` and open the `127.0.0.1` URL it prints. Use a disposable test key for loopback development. For production generation, set `PORTFOLIO_AI_MODEL_ENABLED=1` and supply the provider key to the running server through private runtime settings. Keep local dotenv files and production credentials out of the production build workspace. Configure shared quota only if you want protection across instances. Existing quota installations should move shared `SUPABASE_*` settings into the scoped quota variables and configure a dedicated analytics connection if used. [Environment template](../examples/atlas-portfolio/.env.example) · [Native credential isolation](security.md#control-access-to-the-native-nextjs-integration)

### Build a native installation on Vercel

The native build launches Chrome to read the generated pages. On Vercel's Amazon Linux build image, prepend `dnf install -y nss nspr &&` to the host's Install Command. Keep the host's package manager, lockfile, and existing install steps. For an npm host whose install command is `npm ci`, merge this setting into the host's `vercel.json`:

```json
{
  "installCommand": "dnf install -y nss nspr && PUPPETEER_SKIP_DOWNLOAD=true npm ci"
}
```

The build downloads the Kit's verified Chrome separately. Keep model and database credentials out of the build environment. [Vercel build image](https://vercel.com/docs/builds/build-image) · [Build and runtime credentials](security.md#isolate-builds-and-runtime-credentials)

### Upgrade a customized installation

Keep the Kit version or commit you installed. On a branch of your portfolio, compare a clean copy of that version with the new release, then apply the Kit changes while preserving your layout, theme, and copy. Review the release notes for changes to configuration or dependencies. Run your host's build and type check and repeat the [UI verification steps](../components/portfolio-chat/UI_CUSTOMIZATION.md#verify-your-changes) before deploying. For Hosted, verify the new Kit version and embed against your test portfolio. Stage a production-target deployment to verify production-only features. [Advanced upgrade](advanced-setup.md#change-configuration-or-upgrade)

## Knowledge sources

For Hosted and Vite preview, pages must open at their direct URLs and show their content inside `<main>`. Capture allows same-origin scripts and styles and blocks page-initiated fetch and XHR. Use `/` or lowercase paths with letters, digits and hyphens. The reader can index eligible pages throughout the site. It treats `/projects/<slug>`, `/work/<slug>`, and `/case-studies/<slug>` as project pages. For a custom route, mark the main element with `<main data-portfolio-project="field-notes">` to supply project context. Keep one case study per project ID and language. If a Vite SPA returns 404 at a direct URL, configure a host rewrite. [Vercel Vite rewrites](https://vercel.com/docs/frameworks/frontend/vite#using-vite-to-make-spas)

Hosted discovers sources automatically at build time. It checks up to 50 candidate pages from the homepage, sitemaps, and links on the same site. The `PortfolioAI` crawler applies `robots.txt`, skips private and non-indexable pages, and reads visible English, Chinese, or Japanese content.

Use each page's final address, including a trailing slash when the site serves one. Hosted discovery can resolve one same-site redirect that changes only the final slash.

If `robots.txt` is missing, discovery continues. If the file is temporarily unavailable or redirects off-site, the build stops. Check the public site and retry the build after fixing the response.

| Hosted source setting | When to use it |
| --- | --- |
| `PORTFOLIO_SOURCE_EXCLUDE_PATHS=/archive,/work/internal` | Keep automatic discovery and skip selected paths and their descendants. Separate prefixes with commas or newlines. `/archive` also excludes `/archive/2025`, and `/` applies only to the homepage. |
| `PORTFOLIO_SOURCE_PATHS=/,/work/trail-map` | Index an exact list of rendered page paths. |
| `PORTFOLIO_KNOWLEDGE_CONFIG=./portfolio-knowledge.config.ts` | Curate full rendered pages and excerpts with the source manifest below. |

Use the exact path list or the manifest to switch out of automatic discovery. With an exact path list, exclude a page by removing it from the list. With a manifest, remove it or declare it protected.

Include your homepage for questions about the owner. For example, try “Who is the portfolio owner?” to see the published profile text. The Kit reads visible web and email links in the indexed content and site footer. Give icon-only links a descriptive `aria-label` or `title`, then ask using that label, such as “Where is the Codeberg link?” Replies open the published destination and cite the portfolio page that listed it.

If you need help finding pages, use Node.js 24 to run discovery from your Kit checkout. Replace the example origin with your portfolio's public HTTPS origin.

```sh
npm ci
npm run discover:portfolio -- --origin https://portfolio.example.com
```

The report lists candidate URLs, titles, languages, extracted text section counts, and reasons for skipped paths. When you want to curate an exact list for Hosted, review and edit the printed paths before saving them to `PORTFOLIO_SOURCE_PATHS`. [Basic Setup](../README.md#basic-setup)

After a successful Hosted build, check `/setup` for indexed paths and passage totals. Ask about a detail on an indexed page. Expand **Sources** and open the cited page to check the answer. On desktop, you can select text on the same page and use **Ask AI Kit** to ask about it.

An automatically captured entry specifies `access: "public"`, `format: "rendered"`, and a same-origin `url`. Capture reads the title and language (`en`, `zh`, or `ja`) from the page. For a curated Markdown, MDX, or JSON source, supply a `page` with its URL, title, language, and kind. Explicit case study and project detail metadata also needs a project ID. List each URL/locale once. A protected entry declares `access: "protected"` and a pathname. The path and its descendants stay outside the index.

For Hosted, set `PORTFOLIO_KNOWLEDGE_CONFIG=./portfolio-knowledge.config.ts` and leave `PORTFOLIO_SOURCE_PATHS` unset. For Vite local preview, pass `--manifest ./portfolio-knowledge.config.ts` instead of `--path`. Default-export an object with a `sources` array. Resolve static file paths relative to the directory where you run the publisher. For a separate Hosted deployment, make those files available in the assistant's build checkout and keep their approved public pages up to date. An exact URL list is sufficient if you only need to read your rendered site. [Manifest example](../examples/atlas-portfolio/portfolio-knowledge.config.ts)

| Format | Input | Validation |
| --- | --- | --- |
| `markdown` or `mdx` | Host file and optional heading-to-anchor map | Static AST parsing; executable MDX and raw HTML are rejected. |
| `json` | File containing a `sections` array of title, text and optional anchor | Schema and public page are checked; compare the text against what is actually rendered. |
| `rendered` | Published URL or explicit page metadata | Captures visible portfolio content with an anonymous browser. |
| protected | Pathname only | Excluded from the corpus and retrieval. |

The anonymous verifier requires a successful exact URL, matching HTML language, visible content and valid unique anchors. `X-Robots-Tag`, robots metadata, hidden elements, private markers and protected paths are respected. Rebuild after content or routing changes. See [architecture](architecture.md).

Sections are limited to 3,000 UTF-8 bytes per evidence chunk, including the section title and newline. Whitespace is normalized to single spaces. Ordinary text retains the existing word-boundary behavior; when a token exceeds the available budget or whitespace is combined with another character in a grapheme, native Unicode word and grapheme segmentation is used. This permits long Chinese and Japanese text without inserting spaces or splitting emoji and combining sequences. A grapheme larger than the available budget and malformed Unicode fail explicitly. Source URLs, anchors and section metadata are retained for every chunk; chunk IDs are deterministic for unchanged input.

For reconstruction of normalized section text, join ordinary word-boundary chunks with a single space. For the Unicode fallback (an oversized token or combined-whitespace grapheme), concatenate chunk bodies without adding a separator; any spaces at boundaries are preserved in those bodies. This distinction preserves compatibility with the original chunk format.

## Customize your knowledge base

For a bio, project, or contact update, edit the portfolio page and publish it. Then rebuild the assistant so its answers use the updated text. In automatic mode, add a sitemap entry or an internal link so a new page can be found. In curated mode, update the path list or manifest when pages move. In local preview, rerun your `preview:local` command and restart chat. For a path-based preview, pass `--discover` to review the list again.

For a more specific introduction, add your name and a short bio to the published homepage, or choose a public excerpt from that page in your manifest. A Markdown excerpt can use the published name as its heading and the bio as its body. Set `page.url` to `/` and use the same name for `page.title`. The Kit still reads visible links from the approved page when you use a curated excerpt.

Use a manifest when you want to select specific excerpts, mix web pages with Markdown, MDX, or JSON files, or exclude a section of the site. Save the following as `portfolio-knowledge.config.ts` in the Kit checkout and adjust the routes to match your site.

```ts
export default {
  sources: [
    { access: "public", format: "rendered", url: "/" },
    { access: "public", format: "rendered", url: "/work/trail-map" },
    {
      access: "public",
      format: "markdown",
      file: "knowledge/faq.md",
      page: { url: "/faq", title: "FAQ", language: "en", kind: "page" },
      anchors: { "Project handoffs": "project-handoffs" },
    },
    { access: "protected", url: "/drafts" },
  ],
};
```

Save this excerpt in `knowledge/faq.md`. Publish the same heading and sentence on `/faq`, with the heading ID `project-handoffs`, so the assistant can cite it.

```md
## Project handoffs

Vector maps are delivered as SVG files.
```

- **Local preview** Run `npm run preview:local -- --origin http://127.0.0.1:5173 --manifest ./portfolio-knowledge.config.ts`, then restart `npm run preview:chat`.
- **Hosted** Keep the manifest and source files in the assistant's build checkout. Set `PORTFOLIO_KNOWLEDGE_CONFIG=./portfolio-knowledge.config.ts`, clear `PORTFOLIO_SOURCE_PATHS`, and redeploy.

Edit your website, manifest, and source files to maintain the knowledge base. Each successful rebuild generates a fresh `.portfolio-knowledge` snapshot. Ask about the updated material after rebuilding and open **Sources** to check the linked page.

## Automatic knowledge refresh

Every assistant build creates a new snapshot. In automatic mode, linked or sitemap-listed pages can enter the new snapshot and deleted pages drop out. If you curate paths or a manifest, update it when URLs change. If a rebuild fails, Vercel keeps serving the last successful production deployment. Check **Deployments** for the error and fix the portfolio or source settings before redeploying. [Vercel deployment checks](https://vercel.com/docs/deployment-checks)

These Deploy Hook instructions apply to Basic Setup. AI Model Setup can refresh knowledge from a linked Source Kit folder using the guided CLI. Advanced Setup refreshes knowledge through the workflow that passes runtime-only configuration. [Advanced refresh](advanced-setup.md#enable-automatic-refresh)

In the **assistant** project, open **Settings → Git → Deploy Hooks** and create a hook for the production branch. Vercel supports Deploy Hooks on Hobby for projects connected to a Git repository. Treat the hook URL as a secret. [Vercel Deploy Hooks](https://vercel.com/docs/deploy-hooks)

### Vercel portfolio with GitHub

1. In the **portfolio** project, enable **Settings → Git → Repository Dispatch Events**. Copy its project ID from **Settings → General**. [Vercel Git settings](https://vercel.com/docs/project-configuration/git-settings) · [Vercel GitHub events](https://vercel.com/docs/git/vercel-for-github#repository-dispatch-events)
2. In the portfolio's GitHub repository, open **Settings → Secrets and variables → Actions**. Under **Variables**, add `PORTFOLIO_VERCEL_PROJECT_ID` with the portfolio project ID. Under **Secrets**, add `PORTFOLIO_AI_DEPLOY_HOOK_URL` with the assistant's hook URL.
3. Copy the [example workflow](../examples/refresh-portfolio-knowledge.yml) to `.github/workflows/refresh-portfolio-knowledge.yml` on the portfolio repository's default branch.
4. Publish a source change and check the GitHub **Actions** run. Then open the assistant project's **Deployments** to check the build result. After a successful deployment, check `/setup` and ask about the change. [GitHub repository dispatch](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#repository_dispatch)

The workflow runs on production promotions for the configured project. Preview builds, failed releases, and time between publishes leave the assistant alone. A deliberate production promotion can queue a refresh even when the visible content is identical. If the portfolio project can skip unaffected deployments, enable that in the portfolio's Vercel settings. [Vercel deployment skipping](https://vercel.com/docs/monorepos#skipping-unaffected-projects)

### Other publishing systems

Store the hook URL as `PORTFOLIO_AI_DEPLOY_HOOK_URL` in your publishing system. Run this command after the step that publishes changed content succeeds and the public site is live.

```sh
curl --silent --fail --max-time 20 --output /dev/null --request POST -- "$PORTFOLIO_AI_DEPLOY_HOOK_URL"
```

### Verify the refresh

| Portfolio change | What to check after the assistant rebuilds |
| --- | --- |
| Edit an indexed page | Ask about the new detail and open its citation. |
| Add a project or blog page and link to it | Check that `/setup` lists the new path and the answer cites it. |
| Remove a page while keeping other valid sources | Check that the path is gone from `/setup` and the new deployment can no longer cite it. |
| Publish with no eligible sources on a test site | Check that the assistant build fails in **Deployments** and the previous production deployment stays active. |
| Leave the portfolio idle or publish only a preview | Check that no assistant deploy-hook build is queued. |

### Refresh with direct Vercel AI Model Setup

Publish the portfolio changes first. In the linked Source Kit folder, run `node scripts/setup-ai-model.mjs vercel` and enter the model key at the hidden prompt. For Custom, include `--provider custom` and enter the Base URL and Model ID when prompted. Include the same `--portfolio-url` if you supplied it during setup. Check the candidate's source list and a cited answer before promoting the candidate.

Git and Deploy Hook builds use project defaults. An excerpt-only build that goes live replaces the runtime-only model configuration with Content-based Answers. For manual approval on all production builds, you can disable **Auto-assign Custom Production Domains** under **Settings → Environments → Production → Branch Tracking**. [AI Model Setup deployment](security.md#vercel-hobby-model-deployment) · [Vercel production promotion](https://vercel.com/docs/deployments/promoting-a-deployment#staging-and-promoting-a-production-deployment)

## Hosting limits and retrieval

On Hosted, Standard Search (Keyword Search) is the default. It uses local keyword search with cited excerpts and skips embedding model downloads and inference. Set `PORTFOLIO_RETRIEVAL_MODE=hybrid` to enable Enhanced Search (Hybrid Search) for stronger paraphrase or cross-language matching. The Enhanced Search build downloads about 135 MB of local embedding model files and stores passage vectors in the private snapshot. Normal requests encode only the question. On a Linux CPU host with a custom install command, set `ONNXRUNTIME_NODE_INSTALL=skip` before installing dependencies. The included Vercel install command already sets this. [Retrieval architecture](architecture.md#retrieval-modes)

For a large portfolio, use an exact path list or manifest to focus on key pages. `/setup` shows the number of pages, passages, and snapshot size. Check these alongside build time and cold-start latency before expanding further. Both retrieval modes use a private file snapshot and an in-process index. The optional Supabase setup is for model quota or question records.

### Vercel Hobby setup

Vercel Hobby is for personal, non-commercial use. For commercial portfolios, choose a hosting plan that permits that use. Import this release into a separate Vercel project with the Next.js preset and Node.js 24, then set `PORTFOLIO_SITE_ORIGIN`. Apply per-IP rate limiting to `POST /api/preview` before sharing the chat publicly. Chat and refreshes use hosting resources. [Hobby plan](https://vercel.com/docs/plans/hobby) · [Git deployment rules](https://vercel.com/docs/git#using-hobby-teams) · [Chat rate-limit setup](security.md#limit-public-chat-requests)

For a source ZIP, commit the extracted release to a repository under your personal Git account. Use the Git author identity linked to your Vercel Hobby account, such as your GitHub-provided noreply address. [Git deployment rules](https://vercel.com/docs/git#using-hobby-teams)

For optional generation, use the guided Vercel CLI deploy to keep model credentials in the production runtime and out of the capture build. [Vercel Hobby model deployment](security.md#vercel-hobby-model-deployment)

Track Function CPU time, provisioned memory, and invocations in Vercel Usage. Review the plan's current limits before adding many pages or switching to Enhanced Search. The Hosted integration test prints an estimate based on the local Next.js trace. For the deployed bundle, set `VERCEL_ANALYZE_BUILD_OUTPUT=1` on a test build to see its size and largest files. [Function usage](https://vercel.com/docs/functions/usage-and-pricing) · [Function bundle limits](https://vercel.com/docs/functions/limitations#bundle-size-limits)

For automatic knowledge refreshes, trigger a build after an approved page changes. Review the plan's build concurrency and duration limits. [Vercel build limits](https://vercel.com/docs/limits) · [Automatic knowledge refresh](#automatic-knowledge-refresh)

If you enable generation later, review the provider's budget or credit settings and consider a shared quota for public traffic. Vercel AI Gateway has its own pricing and rate limits. If you use it, set `PORTFOLIO_AI_MODEL` explicitly to an eligible model. [Model setup](../README.md#ai-model-setup) · [AI Gateway pricing](https://vercel.com/docs/ai-gateway/pricing)

### Deploy Button for a public release

For maintainers publishing a release, replace `ENCODED_PUBLIC_RELEASE_REPOSITORY_URL` with the URL-encoded public Git URL for the released source and add this badge above the Hosted quick start. The button opens Vercel's clone-and-deploy flow and asks for the one required environment variable. [Deploy Button source](https://vercel.com/docs/deploy-button/source) · [Deploy Button environment variables](https://vercel.com/docs/deploy-button/environment-variables)

```markdown
[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=ENCODED_PUBLIC_RELEASE_REPOSITORY_URL&project-name=portfolio-ai-assistant&repository-name=portfolio-ai-assistant&env=PORTFOLIO_SITE_ORIGIN&envDescription=Enter%20your%20public%20HTTPS%20portfolio%20homepage%20address.)
```

## Vite local preview

Use local preview to test changes on your own development site with Node.js 24, npm and Chromium. The commands below use Vite. For another framework, use your site's loopback dev server and adapt the development-only loader in step 4. On Windows PowerShell, use `npm.cmd` if the `npm` script is blocked.

1. In the portfolio directory, install its dependencies with its package manager and start its dev server. Open `http://127.0.0.1:5173/` to check that it displays.

   ```sh
   npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
   ```

2. Keep the Vite terminal running. In a second terminal in the Kit checkout, install the Kit and capture pages. Set `--origin` to the address of your portfolio.

   ```sh
   npm ci
   npm run preview:local -- --origin http://127.0.0.1:5173
   ```

   When `preview:local` runs discovery, it shows the candidate details and reasons for skipping paths. Enter `all` or the numbers of specific pages separated by commas. Press Enter on an empty line to cancel. The Kit reuses the approved paths on later runs for the same origin. Add `--discover` when you want to review the list again. For scripted setup, repeat `--path` for each approved page or pass `--manifest` to supply the sources directly.

3. After capture completes, start the chat service in the Kit terminal. Open `http://127.0.0.1:4174/` to test on its own page, or continue to embed it in the portfolio.

   ```sh
   npm run preview:chat
   ```

4. Add this loader before `</body>` in the portfolio's `index.html`. Open the portfolio at `http://127.0.0.1:5173/` and ask about an approved page. Use **Sources** to check the excerpt.

   ```html
   <script type="module">
     if (import.meta.env.DEV && window.location.hostname === "127.0.0.1") {
       const chat = document.createElement("script");
       chat.src = "http://127.0.0.1:4174/embed.js";
       document.body.append(chat);
     }
   </script>
   ```

The capture writes `.portfolio-knowledge/local-preview.json`, which Git ignores. Chat loads that snapshot at startup. Run `preview:local` again and restart chat after editing the portfolio content, changing the approved pages, or moving the portfolio to a different port.

If port 4174 is in use, run `npm run preview:chat -- --port 4175` and use `4175` in the standalone chat URL and the loader. Keep `--origin` pointed to your Vite address.

The embedded widget submits one question at a time. It uses the current route when asking about an approved project page. With a mouse or trackpad, select a passage on an approved portfolio page and click **Ask AI Kit** to add it to your question.

<a name="preview-qwen-locally"></a>

### Preview a model locally

After capturing approved sources, run `node scripts/setup-ai-model.mjs` from the Source Kit folder. Select Qwen or OpenAI and enter your key at the hidden prompt to save it in the Git-ignored `.env.portfolio-ai`. Start or restart chat with `npm run preview:chat -- --model`. If your loader uses port 4175, use `npm run preview:chat -- --port 4175 --model`. For Qwen regions outside Singapore, set the public `QWEN_BASE_URL` in `.env.local` to the endpoint for your key. Repeat setup to rotate a key or run `node scripts/setup-ai-model.mjs local --off` and restart to return to excerpts. For permanent retirement, revoke the old key and remove it from the saved runtime file. [Rotation and retirement steps](security.md#rotate-or-retire-model-credentials) · [Model Studio base URLs](https://www.alibabacloud.com/help/en/model-studio/base-url)

Model preview binds to loopback and can incur provider charges. Ask about an approved page and verify that the linked evidence supports the answer. The preview can return a cited excerpt when model output cannot be used. It displays a diagnostic when the provider rejects the request.

## Example and tests

Copy `examples/atlas-portfolio` into a new directory. Run `node scripts/copy-portfolio-kit.mjs /absolute/path/to/atlas` from the Kit checkout. In the Atlas directory, run `npm ci`, `npm run build` and `npm run typecheck`. Copy its `.env.example` to `.env.local`, set `PORTFOLIO_AI_LOCAL_DEV=1`, and start `npm run dev` to try excerpts.

From the Kit root, `npm run test:offline` runs the regression suite and `npm run test:integration` checks a fresh Atlas installation. `node --import tsx scripts/test-hosted-integration.mts` checks Hosted and `node scripts/test-registry-install.mjs --local` checks the Registry in two hosts. These tests use fake model and quota services.

### Hosted discovery cards

An explicit knowledge manifest can include a `recommendations.projects` array next to `sources`. Use published case-study IDs, in the desired order for questions without a stated interest. Each entry contains `id`, a same-origin `cover` path under `/images/`, localized `alt`, `summary` and `reason` objects keyed by `en`, `zh`, and `ja`, and an `interests` array of short terms visitors might use. `en` is the copy fallback. Enter related terms in every supported language where appropriate.

Discovery questions are handled the same way with generated answers and cited excerpts. Projects and articles use separate groups, and the widget renders links only to the connected portfolio. Articles are drawn from approved sources marked `kind: "blog"`. Other conversations continue to use the normal answer and follow-up flow.
