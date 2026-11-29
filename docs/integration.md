# Integration guide

## Hosted setup

Start with the [Hosted quick start](../README.md#hosted-assistant) and use your existing published portfolio. The Kit builds a private snapshot in the separate assistant project from the public URLs you approve.

- If discovery skips a page, open its direct URL in a private browser window. Check that it opens without a login or redirect and shows the relevant text in `<main>`. The discovery report explains what the reader could access.
- If the widget does not open, check that `PORTFOLIO_SITE_ORIGIN` matches the browser address, including any `www` prefix. Verify that the site permits scripts and frames from the assistant origin and that visitors can access the assistant deployment.
- If an answer is missing or outdated, check the assistant build log for the expected page and indexed passages. Publish your site changes first, then redeploy the assistant and verify the same question and citation.

## Install into an existing host

1. From the Kit checkout, run `node scripts/copy-portfolio-kit.mjs /absolute/path/to/your-app`. The host must already have `package.json`. The installer adds the same files as the registry, including `.portfolio-ai/SETUP.md`, and refuses to overwrite existing files. Keep the installed `PORTFOLIO_AI_LICENSE` notice.
2. Merge the dependencies and scripts from [`examples/atlas-portfolio/package.json`](../examples/atlas-portfolio/package.json) into your host. This example uses Node 24, Next 16 and React 19; verify compatibility if your stack differs. Do not replace your existing layout or lockfile. Run your package manager to update the lockfile.
3. Adapt the Atlas [server configuration](../examples/atlas-portfolio/portfolio-assistant.server.ts), [chat route](../examples/atlas-portfolio/app/api/studio-assistant/route.ts) and [click route](../examples/atlas-portfolio/app/api/studio-assistant/click/route.ts). Use the Node runtime and allow enough time for the 45-second provider deadline. Set `chatRoutes` and output tracing as in [Atlas's Next configuration](../examples/atlas-portfolio/next.config.ts).
4. Import `PortfolioChatPanel` from your installed `components/portfolio-chat/portfolio-chat-panel` in your root layout as in [Atlas](../examples/atlas-portfolio/app/layout.tsx). Set your own owner name, paths, endpoint, languages and suggestions. The panel takes only browser-safe options; keep database and model credentials on the server.
5. Create `portfolio-knowledge.config.ts` based on the [Atlas manifest](../examples/atlas-portfolio/portfolio-knowledge.config.ts). Use `tsx scripts/portfolio-knowledge/publish.mts` as the build command so the Next build, corpus and file tracing stay synchronized. Run `npm run build` from your host directory before starting local chat, and rebuild when the approved sources change. Update `publishedPaths` in the panel when published routes change.
6. Copy the environment template to your host's `.env.local` and set `PORTFOLIO_AI_LOCAL_DEV=1`. Run `node scripts/portfolio-chat/dev-server.mjs` and open the `127.0.0.1` URL it prints. For native generation, use `PORTFOLIO_AI_MODEL_ENABLED=1` and configure separate runtime credentials and quota. Existing installations should move shared `SUPABASE_*` settings into the AIK quota variables and configure a dedicated analytics connection if used. [Environment template](../examples/atlas-portfolio/.env.example) · [Security and deployment](security.md#isolate-builds-and-runtime-credentials)

### Upgrade a customized installation

Keep the Kit version or commit you installed. On a branch of your portfolio, compare a clean copy of that version with the new release, then apply the Kit changes while preserving your layout, theme, and copy. Review the release notes for changes to configuration or dependencies. Run your host's build and type check and repeat the [UI verification steps](../components/portfolio-chat/UI_CUSTOMIZATION.md#verify-your-changes) before deploying. For Hosted, use a preview deployment with the new Kit version and verify the embed against an approved page on your test portfolio.

## Knowledge sources

For Hosted and Vite preview, approved pages must open at their direct URLs and show their content inside `<main>`. Capture allows same-origin scripts and styles and blocks page-initiated fetch and XHR. Use `/` or lowercase paths with letters, digits and hyphens. The reader treats `/projects/<slug>`, `/work/<slug>`, and `/case-studies/<slug>` as project pages. For a custom route, you can mark the main element with `<main data-portfolio-project="field-notes">`. Keep one case study per project ID and language. If a Vite SPA returns 404 at a direct URL, configure a host rewrite. [Vercel Vite rewrites](https://vercel.com/docs/frameworks/frontend/vite#using-vite-to-make-spas)

Approve your homepage for questions about the owner. For example, try “Who is the portfolio owner?” to see the published profile text. The Kit reads visible web and email links in the approved content and site footer. Give icon-only links a descriptive `aria-label` or `title`, then ask using that label, such as “Where is the Codeberg link?” Replies open the published destination and cite the portfolio page that listed it.

If you need help finding pages, use Node.js 24 to run discovery from your Kit checkout. Replace the example origin with your portfolio's public HTTPS origin.

```sh
npm ci
npm run discover:portfolio -- --origin https://portfolio.example.com
```

Discovery checks up to 50 pages it finds through sitemaps and links on the same site. The report lists candidate URLs, titles, languages, and extracted text section counts before approval. It also gives reasons for skipping paths. Candidates must open anonymously and contain visible portfolio text. For Hosted, review and edit the printed paths before setting the environment variables. [Hosted setup](../README.md#hosted-assistant)

Local preview and Hosted builds use the exact approved paths or the configured manifest. After a successful build, check the log for the indexed passage and link counts for each public page and the total number of excluded paths. Ask “Who is the portfolio owner?” if you included the homepage, or ask about a detail on an approved project page. Expand **Sources** and open the cited page to check the answer. On a desktop approved page, select some text and try **Ask AI Kit** to ask about the selected passage.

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

For a bio, project, or contact update, edit the portfolio page and publish it. Then rebuild the assistant so its answers use the updated text. Add or remove paths in `PORTFOLIO_SOURCE_PATHS` for Hosted. In local preview, rerun your `preview:local` command and restart chat. For a path-based preview, pass `--discover` to review the list again.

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

Each assistant deployment rebuilds knowledge from the approved sources. Update `PORTFOLIO_SOURCE_PATHS` or the manifest when you add or remove a source. A failed production build leaves the last successful assistant deployment serving.

Create a Vercel Deploy Hook for the **assistant project's** production branch. Store the hook URL in your publishing system's secrets and trigger it after your **portfolio site's** release is live. [Vercel Deploy Hooks](https://vercel.com/docs/deploy-hooks)

- **Vercel with GitHub.** Enable `repository_dispatch` in the portfolio project's Vercel Git settings. Copy the example to `.github/workflows/refresh-portfolio-knowledge.yml` on the portfolio repository's default branch. Set the Actions variable `PORTFOLIO_VERCEL_PROJECT_ID` to the portfolio project's ID and the Actions secret `PORTFOLIO_AI_DEPLOY_HOOK_URL` to the assistant's hook URL. [Workflow example](../examples/refresh-portfolio-knowledge.yml) · [Vercel GitHub events](https://vercel.com/docs/git/vercel-for-github#repository-dispatch-events)
- **Other publishing systems.** Send the following request from the step that runs after your site is live.

  ```sh
  curl --silent --fail --max-time 20 --output /dev/null --request POST -- "$PORTFOLIO_AI_DEPLOY_HOOK_URL"
  ```

Test the hook by publishing a change to one approved page. After the assistant rebuilds, ask about the new text and check the citation.

## Hosting limits and retrieval

With `PORTFOLIO_RETRIEVAL_MODE` unset or set to `hybrid`, the build downloads about 135 MB of local embedding model files and stores passage vectors in the private snapshot. Normal requests encode only the question. On a Linux CPU host with a custom install command, set `ONNXRUNTIME_NODE_INSTALL_CUDA=skip` before installing dependencies. The Hosted Vercel install command already sets this. [Retrieval architecture](architecture.md#retrieval-modes)

Set `PORTFOLIO_RETRIEVAL_MODE=keyword` for build and runtime to skip model files and embedding inference. Keyword search supports cited excerpts and optional generation. It needs closer wording matches than Hybrid search.

For a large portfolio, start with your homepage and selected case studies. Add public sections through the path list or a manifest. The Hosted build log prints the page count, passage count, and snapshot size. Check these alongside build time and cold-start latency before expanding further. Both retrieval modes use a private file snapshot and an in-process index. The optional Supabase setup is for model quota or question records. A separate searchable index would be a new integration for sites that outgrow the file snapshot.

### Vercel Hobby setup

Vercel Hobby is for personal, non-commercial use. For commercial portfolios, choose a hosting plan that permits that use. Fork the Kit into your own GitHub account and import the fork into your assistant project. Set these variables and select a few approved public pages with `PORTFOLIO_SOURCE_PATHS`. [Hobby plan](https://vercel.com/docs/plans/hobby) · [Git deployment rules](https://vercel.com/docs/git#using-hobby-teams)

```dotenv
PORTFOLIO_RETRIEVAL_MODE=keyword
PORTFOLIO_HOSTED_MODEL=0
```

This preset uses cited excerpts without a model API key or database. Apply per-IP rate limiting to `POST /api/preview` before sharing the chat publicly. Chat and refreshes use hosting resources. Switch to Hybrid when the site needs stronger cross-language or paraphrase matching. [Hobby eligibility](https://vercel.com/legal/terms) · [Chat rate-limit setup](security.md#limit-public-chat-requests)

Track Function CPU time, provisioned memory, and invocations in Vercel Usage. Review the plan's current limits before adding many pages or switching to Hybrid. The Hosted integration test prints an estimate based on the local Next.js trace. For the deployed bundle, set `VERCEL_ANALYZE_BUILD_OUTPUT=1` on a test build to see its size and largest files. [Function usage](https://vercel.com/docs/functions/usage-and-pricing) · [Function bundle limits](https://vercel.com/docs/functions/limitations#bundle-size-limits)

For automatic knowledge refreshes, trigger a build after an approved page changes. Review the plan's build concurrency and duration limits. [Vercel build limits](https://vercel.com/docs/limits) · [Automatic knowledge refresh](#automatic-knowledge-refresh)

If you enable generation later, configure a model quota backend and review the provider's own budget or credit settings. Vercel AI Gateway's free tier has its own monthly credit, eligible models, and per-model rate limits. Those are separate from the Hobby hosting allowance. If you use it, set `PORTFOLIO_AI_MODEL` explicitly to an eligible model. [Model setup](../README.md#optional-model-replies) · [AI Gateway pricing](https://vercel.com/docs/ai-gateway/pricing)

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

### Preview Qwen locally

Set the following in the Kit's Git-ignored `.env.local`, then restart chat with `npm run preview:chat -- --model`. If your loader uses port 4175, run `npm run preview:chat -- --port 4175 --model`. Use a key and base URL from the same Model Studio region. [API keys](https://www.alibabacloud.com/help/en/model-studio/get-api-key) · [Base URLs](https://www.alibabacloud.com/help/en/model-studio/base-url)

```dotenv
PORTFOLIO_AI_PROVIDER=qwen
QWEN_API_KEY=your-key
QWEN_BASE_URL=https://your-workspace.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1
QWEN_MODEL=qwen3.7-flash
QWEN_JSON_MODE=object
QWEN_ENABLE_THINKING=false
```

Model preview binds to loopback and can incur provider charges. Ask about an approved page and verify that the linked evidence supports the answer. If the reply displays a notice about a portfolio excerpt, the model output could not be used and the Kit returned cited evidence directly. To try another provider, use its server environment variables from the [environment template](../.env.example) and restart chat with `--model`.

## Example and tests

Copy `examples/atlas-portfolio` into a new directory. Run `node scripts/copy-portfolio-kit.mjs /absolute/path/to/atlas` from the Kit checkout. In the Atlas directory, run `npm ci`, `npm run build` and `npm run typecheck`. Copy its `.env.example` to `.env.local`, set `PORTFOLIO_AI_LOCAL_DEV=1`, and start `npm run dev` to try excerpts.

From the Kit root, `npm run test:offline` runs the regression suite and `npm run test:integration` checks a fresh Atlas installation. `node --import tsx scripts/test-hosted-integration.mts` checks Hosted and `node scripts/test-registry-install.mjs --local` checks the Registry in two hosts. These tests use fake model and quota services.
