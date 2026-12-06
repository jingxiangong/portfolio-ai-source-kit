import { createHash } from "node:crypto";
import { validatedModelId } from "../portfolio-chat/model-settings.mjs";
import type { HostedModelStatus, HostedSetupConnections, HostedSetupModel } from "./runtime";

type SetupStatus = {
  deploymentOrigin: string;
  origin: string;
  paths: string[];
  pageTitles: Record<string, string>;
  passages: number;
  snapshotBytes: number;
  builtAt?: string;
  retrieval: "keyword" | "hybrid";
  modelStatus: HostedModelStatus;
  modelDetails?: HostedSetupModel;
  connections: HostedSetupConnections;
};

const repository = "https://github.com/vincentlow02/portfolio-ai-source-kit";
const releasedDocsRef = "v1.2.11";
const providerNames: Record<string, string> = { qwen: "Qwen", openai: "OpenAI", gateway: "Vercel AI Gateway", custom: "Custom (OpenAI-compatible)" };
const setupProviders = {
  qwen: { name: "Qwen", key: "QWEN_API_KEY", keyGuide: "https://www.alibabacloud.com/help/en/model-studio/get-api-key", hint: "Create a pay-as-you-go Model Studio API key in Singapore for the default endpoint." },
  openai: { name: "OpenAI", key: "OPENAI_API_KEY", keyGuide: "https://platform.openai.com/api-keys", hint: "Create an API key in an OpenAI project with API billing enabled." },
  custom: { name: providerNames.custom, key: "PORTFOLIO_AI_CUSTOM_API_KEY", keyGuide: "", hint: "Use a trusted public HTTPS endpoint that supports OpenAI Chat Completions and structured JSON Schema output. Use a dedicated key for that service." },
};

function isSetupProvider(provider: unknown): provider is keyof typeof setupProviders {
  return typeof provider === "string" && Object.hasOwn(setupProviders, provider);
}

const setupTopicTitles = {
  website: "Add to your website",
  "ai-answers": "AI-generated Answers",
  "smarter-search": "Enhanced Search",
  "usage-controls": "AI Usage & Cost Limits",
  "question-saving": "Question Saving",
  knowledge: "Advanced knowledge details",
};

type SetupTopic = keyof typeof setupTopicTitles;
export type SetupPage = "home" | SetupTopic;

function setupPath(topic: SetupTopic) {
  return `/setup/${topic}`;
}

export function getSetupPage(pathname: string): SetupPage | undefined {
  if (pathname === "/setup") return "home";
  if (!pathname.startsWith("/setup/")) return;
  const topic = pathname.slice("/setup/".length);
  if (Object.hasOwn(setupTopicTitles, topic)) return topic as SetupTopic;
}

const searchLabels = {
  keyword: { label: "Standard Search", technical: "Keyword Search" },
  hybrid: { label: "Enhanced Search", technical: "Hybrid Search" },
};

const answerPresentation = {
  off: {
    usage: "Off",
    costStatus: "The AI model is off.",
    action: "Set up your AI model",
    legacyLabel: "Off",
  },
  "not-configured": {
    usage: "Setup incomplete",
    costStatus: "AI setup is incomplete. Your assistant is using content-based answers.",
    action: "Finish AI setup",
    legacyLabel: "Not configured",
  },
  configured: {
    usage: "Configured",
    costStatus: "AI answers are configured. Model usage fees may apply.",
    action: "Manage AI answers",
    legacyLabel: "Configured",
  },
} satisfies Record<HostedModelStatus, { usage: string; costStatus: string; action: string; legacyLabel: string }>;

const quotaPresentation = {
  "not-configured": "Shared Supabase quota is optional. Built-in limits apply per running instance. Eligible deployments can also add a Vercel Firewall limit.",
  incomplete: "Supabase quota setup is incomplete. Check the connection settings and usage limits.",
  configured: "Supabase quota settings are in place. Verify the connection in a test deployment.",
} satisfies Record<HostedSetupConnections["supabaseQuotaStatus"], string>;

const postgresQuotaPresentation = {
  conflict: "Both PostgreSQL and Supabase quota settings are present. Choose one quota backend to enable model requests.",
  incomplete: "PostgreSQL quota setup is incomplete. Check the database connection settings and usage limits.",
  configured: "PostgreSQL quota settings are in place. Verify the connection in a test deployment.",
} satisfies Record<Exclude<HostedSetupConnections["postgresQuotaStatus"], "not-configured">, string>;

function quotaStatusText(connections: HostedSetupConnections) {
  if (connections.modelQuotaBackend === "vercel") return "Vercel Firewall shared quota is selected. The assistant uses content-based answers when the rule is unavailable.";
  if (connections.modelQuotaBackend === "invalid" && connections.postgresQuotaStatus === "conflict") return postgresQuotaPresentation.conflict;
  if (connections.modelQuotaBackend === "invalid") return "The selected shared quota setting is invalid. Check the server configuration.";
  if (connections.modelQuotaBackend === "postgres") {
    return postgresQuotaPresentation[connections.postgresQuotaStatus === "not-configured" ? "incomplete" : connections.postgresQuotaStatus];
  }
  if (connections.modelQuotaBackend === "supabase") {
    return quotaPresentation[connections.supabaseQuotaStatus === "not-configured" ? "incomplete" : connections.supabaseQuotaStatus];
  }
  return quotaPresentation["not-configured"];
}

const loggingPresentation = {
  off: { label: "Off", description: "Question saving is off.", action: "Set up question saving" },
  incomplete: { label: "Setup incomplete", description: "Question saving needs more setup.", action: "Finish question saving setup" },
  configured: { label: "Configured", description: "Question saving is configured.", action: "View question saving settings" },
} satisfies Record<HostedSetupConnections["questionLoggingStatus"], { label: string; description: string; action: string }>;

const styles = `
  :root { color-scheme: light; font: 16px/1.55 system-ui, sans-serif; color: #262536; background: #f7f7fb; }
  * { box-sizing: border-box; }
  body { margin: 0; }
  main { max-width: 64rem; margin: 0 auto; padding: 2.5rem 1.5rem 4rem; }
  h1, h2, h3, p, dl { margin: 0; }
  h1 { font-size: clamp(2rem, 6vw, 3.15rem); line-height: 1.08; letter-spacing: -.05em; text-wrap: balance; }
  h2 { margin-bottom: .85rem; font-size: 1.22rem; line-height: 1.25; letter-spacing: -.025em; }
  h3 { font-size: 1rem; line-height: 1.35; }
  dt, .hint, .site-line { color: #55596e; }
  dt, .hint { font-size: .875rem; }
  dd { margin: 0; font-weight: 600; }
  a { color: #4942a2; text-underline-offset: .19em; overflow-wrap: anywhere; }
  a:hover { color: #30297b; }
  :focus-visible { outline: 2px solid #4f45b3; outline-offset: 4px; }
  .brand { margin-bottom: 2rem; color: #423a83; font-size: .92rem; font-weight: 750; }
  .intro { padding: .9rem 0 1.1rem; }
  .site-line { margin-top: .75rem; }
  .site-line a { font-weight: 650; }
  .cost-summary { display: flex; flex-wrap: wrap; gap: .4rem; margin-top: .7rem; padding: 0; list-style: none; }
  .cost-summary li { padding: .18rem .55rem; border-radius: .4rem; background: #efedf9; color: #442f86; font-size: .82rem; font-weight: 650; }
  .actions { display: flex; flex-wrap: wrap; gap: .65rem; margin-top: 1.2rem; }
  .button, button { display: inline-block; border: 1px solid #dedbea; border-radius: .55rem; padding: .6rem .95rem; color: #392e82; background: #fff; font: inherit; font-size: .9rem; font-weight: 650; cursor: pointer; text-decoration: none; }
  .button:hover, button:hover { background: #efedf9; }
  .primary { color: #fff; border-color: #4942a2; background: #4942a2; }
  .primary:hover { color: #fff; background: #30297b; }
  [hidden] { display: none; }
  section { margin-top: 1rem; padding: 1.35rem 1.5rem; background: #fff; border: 1px solid #e2dfeb; border-radius: .85rem; }
  .overview { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .65rem; }
  .overview > div { padding: .65rem .85rem; border: 1px solid #ece9f2; border-radius: .55rem; background: #faf9fc; }
  .overview dd { font-size: 1.02rem; overflow-wrap: anywhere; }
  .technical-label { display: block; margin-top: .125rem; color: #55596e; font-size: .75rem; font-weight: 400; line-height: 1.4; }
  .overview-copy { margin-top: .85rem; color: #55596e; }
  .upgrade-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: .75rem; margin-top: 1rem; }
  .upgrade { padding: .95rem; border: 1px solid #ece9f2; border-radius: .6rem; }
  .upgrade p { margin-top: .35rem; }
  .upgrade .status { color: #55596e; font-size: .875rem; }
  .setup-link { display: inline-block; margin-top: .75rem; font-size: .925rem; font-weight: 650; }
  .back-link { margin: 0 0 .6rem; }
  .detail-copy { color: #55596e; overflow-wrap: anywhere; }
  .detail-copy > * + * { margin-top: .75rem; }
  .detail-copy > .steps { margin-top: .75rem; }
  .detail-copy strong { color: #262536; }
  table { width: 100%; border-collapse: collapse; text-align: left; }
  th, td { padding: .8rem .85rem .8rem 0; vertical-align: top; overflow-wrap: anywhere; }
  th:last-child, td:last-child { padding-right: 0; }
  thead th { padding-block: .6rem; color: #55596e; font-size: .82rem; font-weight: 650; }
  tbody tr { border-top: 1px solid #ece9f2; }
  tbody th { font-size: .925rem; font-weight: 650; }
  tbody tr:last-child > * { padding-bottom: .3rem; }
  .hint { margin-top: .25rem; }
  .steps { margin: 0; padding-left: 1.35rem; }
  .steps > li { padding-left: .2rem; }
  .steps > li + li { margin-top: 1.15rem; }
  .steps > li::marker { color: #4942a2; font-weight: 650; }
  .steps p { margin-top: .25rem; color: #55596e; }
  pre { margin: .55rem 0 0; padding: .8rem; background: #f3f2f8; color: #303044; border-radius: .5rem; white-space: pre-wrap; overflow-wrap: anywhere; user-select: all; }
  code { font: .875rem/1.6 ui-monospace, "Cascadia Mono", Consolas, monospace; }
  .copy-row { display: flex; align-items: center; gap: .75rem; flex-wrap: wrap; }
  .copy-row p { margin: 0; font-size: .875rem; }
  .platform { margin-top: .5rem; font-size: .875rem; }
  select { max-width: 100%; margin: 0 0 .15rem .4rem; border: 1px solid #dedbea; border-radius: .4rem; padding: .35rem; color: #262536; background: #fff; font: inherit; }
  .details { display: flex; flex-wrap: wrap; gap: .75rem 1.75rem; margin: 0 0 .85rem; }
  .model-providers { display: flex; flex-wrap: wrap; gap: .5rem; margin-top: .6rem; }
  .model-providers [aria-current] { border-color: #4942a2; background: #efedf9; }
  .source-table th:first-child { width: 52%; }
  .source-table td { color: #55596e; }
  .footer-links { display: flex; flex-wrap: wrap; gap: .65rem 1.35rem; padding-top: 1.25rem; font-size: .875rem; }
  @media (max-width: 36rem) {
    main { padding: 1.5rem 1rem 2.5rem; }
    .brand { margin-bottom: 1rem; }
    .intro { padding: .75rem 0 .5rem; }
    section { padding: 1rem; }
    .overview { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .overview > div { padding: .5rem .65rem; }
    .upgrade-grid { grid-template-columns: minmax(0, 1fr); }
    .source-table th:first-child { width: 45%; }
  }
`;

const setupScript = `
  const code = document.getElementById('embed-code');
  const button = document.getElementById('copy-embed');
  const feedback = document.getElementById('copy-feedback');
  button.hidden = false;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      feedback.textContent = 'Embed code copied.';
    } catch {
      code.parentElement.focus();
      window.getSelection()?.selectAllChildren(code);
      feedback.textContent = 'Code selected. Use your device’s Copy command.';
    }
  });

  const platform = document.getElementById('website-platform');
  const instructions = document.querySelectorAll('[data-platform]');
  const showInstructions = () => {
    for (const instruction of instructions) {
      instruction.hidden = instruction.dataset.platform !== platform.value;
    }
  };
  platform.parentElement.hidden = false;
  platform.addEventListener('change', showInstructions);
  showInstructions();
`;

function cspHash(source: string) {
  return `'sha256-${createHash("sha256").update(source).digest("base64")}'`;
}

export const setupContentPolicy = `default-src 'none'; style-src ${cspHash(styles)}; script-src ${cspHash(setupScript)}; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`;

export function setupDeploymentOrigin(request: Request) {
  const url = new URL(request.url);
  const host = (request.headers.get("Host") ?? url.host).toLowerCase();
  if (/^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/u.test(host)) return `${url.protocol}//${host}`;
  if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/u.test(host)) {
    throw new Error("Invalid Hosted Assistant domain");
  }
  return `https://${host}`;
}

function escapeHtml(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

const localeNumber = new Intl.NumberFormat("en-US");
const kibibytes = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const utcDateTime = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

function assistantOverview(status: SetupStatus) {
  const hybrid = status.retrieval === "hybrid";
  const search = searchLabels[status.retrieval];
  const answer = answerPresentation[status.modelStatus];
  const generatesAnswers = status.modelStatus === "configured";
  const { questionLoggingStatus } = status.connections;
  const logging = loggingPresentation[questionLoggingStatus];

  return `
    <!-- Compatibility with previously installed deployment checks: <dt>Retrieval</dt><dd>${hybrid ? "Hybrid" : "Keyword"}</dd><dt>Model</dt><dd>${answer.legacyLabel}</dd> -->
    <section aria-labelledby="overview-title">
      <h2 id="overview-title">Your assistant at a glance</h2>
      <dl class="overview">
        <div><dt>Answer mode</dt><dd>${generatesAnswers ? "AI-generated Answers" : "Content-based Answers"}<span class="technical-label">${generatesAnswers ? "LLM Generation" : "Extractive Answers"}</span></dd></div>
        <div data-retrieval="${status.retrieval}"><dt>Search mode</dt><dd>${search.label}<span class="technical-label">${search.technical}</span></dd></div>
        <div data-model-status="${status.modelStatus}"><dt>AI model usage</dt><dd>${answer.usage}</dd></div>
        <div data-question-logging="${questionLoggingStatus}"><dt>Question Saving<span class="technical-label">Question Logging</span></dt><dd>${logging.label}</dd></div>
      </dl>
      <p class="overview-copy">${generatesAnswers
        ? "Your assistant can write answers based on your portfolio and link to the pages it used."
        : "Your assistant shows relevant quotes from your portfolio with links to the source pages, without calling an external AI model."}</p>
    </section>`;
}

function assistantUpgrades(status: SetupStatus) {
  const answer = answerPresentation[status.modelStatus];
  const hybrid = status.retrieval === "hybrid";
  const { supabaseQuotaStatus, postgresQuotaStatus, questionLoggingStatus } = status.connections;
  const logging = loggingPresentation[questionLoggingStatus];

  return `
    <section aria-labelledby="upgrades-title">
      <h2 id="upgrades-title">Enhance your assistant</h2>
      <p class="hint">Your assistant can answer from your portfolio without these upgrades.</p>
      <div class="upgrade-grid">
        <article class="upgrade">
          <h3>Connect an AI Model<span class="technical-label">LLM Generation</span></h3>
          <p>Write answers in everyday language using your portfolio.</p>
          <p class="status">Requires a model API key. Usage fees may apply.</p>
          <a class="setup-link" href="${setupPath("ai-answers")}">${answer.action}</a>
        </article>
        <article class="upgrade">
          <h3>${hybrid ? "Enhanced Search" : "Enable Enhanced Search"}<span class="technical-label">Hybrid Search</span></h3>
          <p>Find relevant pages when visitors use different words to ask about the same topic.</p>
          <p class="status">${hybrid ? "In use. Search has no model API fees." : "Search has no model API fees."}</p>
          <a class="setup-link" href="${setupPath("smarter-search")}">${hybrid ? "View search settings" : "Set up Enhanced Search"}</a>
        </article>
        <article class="upgrade" data-supabase-quota="${supabaseQuotaStatus}" data-postgres-quota="${postgresQuotaStatus}">
          <h3>AI Usage &amp; Cost Limits<span class="technical-label">Shared Quota</span></h3>
          <p>Review built-in limits and optional controls for public traffic and spending.</p>
          <p class="status">${answer.costStatus}</p>
          <a class="setup-link" href="${setupPath("usage-controls")}">View usage controls</a>
        </article>
        <article class="upgrade">
          <h3>Question Saving<span class="technical-label">Question Logging</span></h3>
          <p>Save questions and replies to learn what visitors ask about your work.</p>
          <p class="status">${logging.description}</p>
          <a class="setup-link" href="${setupPath("question-saving")}">${logging.action}</a>
        </article>
      </div>
    </section>`;
}

function installationSteps(status: SetupStatus, includeGuides = false) {
  const script = `<script src="${status.deploymentOrigin}/embed.js" referrerpolicy="strict-origin" defer></script>`;
  const connectedOrigin = escapeHtml(status.origin);
  return `
      <ol class="steps">
        <li>
          <div class="copy-row">
            <strong>Copy the chat code</strong>
            <button type="button" id="copy-embed" hidden>Copy code</button>
            <p id="copy-feedback" role="status"></p>
          </div>
          <pre tabindex="0" aria-label="Embed code"><code id="embed-code">${escapeHtml(script)}</code></pre>
        </li>
        <li>
          <strong>Choose your website platform and paste the code</strong>
          <div class="platform" hidden>
            <label for="website-platform">Website platform</label>
            <select id="website-platform" aria-controls="paste-instructions">
              <option value="other">Other or custom HTML</option>
              <option value="framer">Framer</option>
              <option value="webflow">Webflow</option>
            </select>
          </div>
          <div id="paste-instructions" aria-live="polite">
            <p data-platform="other">Paste the code into your website’s site-wide footer code. If you edit HTML directly, paste it just before <code>&lt;/body&gt;</code> on each page.</p>
            <p data-platform="framer" hidden>In <strong>Project Settings → Custom Code</strong>, choose <strong>Add Script</strong>. Paste the code, place it at the end of <code>&lt;body&gt;</code>, choose <strong>Once</strong>, and apply it to all pages.${includeGuides ? ` <a href="https://www.framer.com/help/articles/how-to-add-custom-code/">Framer’s custom code guide</a>` : ""}</p>
            <p data-platform="webflow" hidden>In <strong>Site settings → Custom code</strong>, paste the code into <strong>Footer code</strong> and select <strong>Save changes</strong>.${includeGuides ? ` <a href="https://help.webflow.com/hc/en-us/articles/33961357265299-Custom-code-in-head-and-body-tags">Webflow’s custom code guide</a>` : ""}</p>
          </div>
        </li>
        <li>
          <strong>Publish and test your website</strong>
          <p>Publish your changes, then <a href="${connectedOrigin}">open your website</a> and look for the chat button.</p>
        </li>
      </ol>`;
}

function assistantKnowledge(status: SetupStatus, advanced = false) {
  const connectedOrigin = escapeHtml(status.origin);
  const pages = localeNumber.format(status.paths.length);
  const updated = status.builtAt
    ? `<time datetime="${status.builtAt}">${utcDateTime.format(Date.parse(status.builtAt))} UTC</time>`
    : "Unavailable";
  return `
    <section aria-labelledby="sources-title">
      <h2 id="sources-title">${advanced ? "Pages your assistant uses" : "Your assistant's knowledge"}</h2>
      <dl class="details">
        <div><dt>Pages</dt><dd>${pages}</dd></div>
        <div><dt>Text sections</dt><dd>${localeNumber.format(status.passages)}</dd></div>
        ${advanced ? `<div><dt>Saved content size</dt><dd>${kibibytes.format(status.snapshotBytes / 1024)} KiB</dd></div>` : ""}
        <div><dt>Last updated</dt><dd>${updated}</dd></div>
      </dl>
      <table class="source-table" aria-label="Pages your assistant uses">
        <thead><tr><th scope="col">Page</th><th scope="col">Website path</th></tr></thead>
        <tbody>${status.paths.map(path => {
          const title = status.pageTitles[path] || (path === "/" ? "Home" : path);
          const safePath = escapeHtml(path);
          return `<tr><th scope="row"><a href="${connectedOrigin}${safePath}">${escapeHtml(title)}</a></th><td><code>${safePath.replaceAll("/", "/<wbr>")}</code></td></tr>`;
        }).join("")}</tbody>
      </table>
      ${advanced ? "" : `<a class="setup-link" href="${setupPath("knowledge")}">Advanced knowledge details</a>`}
    </section>
  `;
}

function readyView(status: SetupStatus) {
  const connectedOrigin = escapeHtml(status.origin);
  const siteName = escapeHtml(new URL(status.origin).hostname);
  const pages = localeNumber.format(status.paths.length);
  const generatesAnswers = status.modelStatus === "configured";
  return `
    <header class="intro">
      <h1>Your assistant is ready to try</h1>
      <p class="site-line">Using ${pages} ${status.paths.length === 1 ? "page" : "pages"} from <a href="${connectedOrigin}">${siteName}</a></p>
      <ul class="cost-summary" aria-label="Model costs">${generatesAnswers
        ? `<li>AI answers configured</li><li>Model usage fees may apply</li>`
        : `<li>No model API key required</li><li>No model API costs</li>`}</ul>
      <div class="actions">
        <a class="button primary" href="/">Try your assistant</a>
        <a class="button" href="${setupPath("website")}">Add to your website</a>
      </div>
    </header>
    ${assistantOverview(status)}
    <section id="add-to-website" aria-labelledby="connect-title">
      <h2 id="connect-title">Add to your website</h2>
      ${installationSteps(status)}
      <a class="setup-link" href="${setupPath("website")}">Website integration details</a>
    </section>
    ${assistantUpgrades(status)}
    ${assistantKnowledge(status)}
  `;
}

function modelSetup(status: SetupStatus, requestedProvider: unknown, sourceGuide: string) {
  const modelGuide = `${sourceGuide}/docs/advanced-setup.md#generated-answers`;
  const byokGuide = `${sourceGuide}/README.md#ai-model-setup`;
  const model = status.modelStatus === "configured" ? status.modelDetails : undefined;
  const modelName = model?.provider !== "custom" ? validatedModelId(model?.name, process.env) : null;
  const selected = isSetupProvider(requestedProvider) ? requestedProvider
    : isSetupProvider(model?.provider) ? model.provider : "qwen";
  const provider = setupProviders[selected];
  return `
    <section class="detail-copy" aria-labelledby="ai-steps-title">
      <h2 id="ai-steps-title">${model ? "Manage AI answers" : "Connect your API key"}</h2>
      <p>${answerPresentation[status.modelStatus].costStatus}</p>
      ${model ? `<p>Configured model <strong>${escapeHtml(providerNames[model.provider] ?? model.provider)}</strong>${modelName ? ` · <code>${escapeHtml(modelName)}</code>` : ""}</p>` : ""}
      <ol class="steps">
        <li>
          <strong>Choose a provider</strong>
          <nav class="model-providers" aria-label="Model provider">
            ${Object.entries(setupProviders).map(([id, option]) => `<a class="button" href="?provider=${id}"${id === selected ? ' aria-current="true"' : ""}>${option.name}</a>`).join("")}
          </nav>
          <p>${provider.hint}${provider.keyGuide ? ` <a href="${provider.keyGuide}">Get your ${provider.name} API key</a>.` : ""}</p>
        </li>
        <li>
          <strong>Enable AI answers on your server</strong>
          <p>On Vercel, run this command in your linked assistant project and enter your API key at the hidden prompt. It creates a candidate that you can promote after testing. If the project has no portfolio origin setting yet, add <code>--portfolio-url https://your-portfolio.example</code>.</p>
          <pre><code>node scripts/setup-ai-model.mjs vercel --provider ${selected}</code></pre>
          ${selected === "custom" ? "<p>The CLI also prompts for your HTTPS Base URL and Model ID.</p>" : ""}
          <p>On a self-hosted server, run <code>node scripts/setup-ai-model.mjs local --provider ${selected}</code> and restart the assistant with <code>PORTFOLIO_AI_DEPLOYMENT=production</code>. For manual setup, pass these variables to the server runtime.</p>
          <pre><code>PORTFOLIO_AI_DEPLOYMENT=production
PORTFOLIO_HOSTED_MODEL=1
PORTFOLIO_AI_PROVIDER=${selected}
${selected === "custom" ? "PORTFOLIO_AI_CUSTOM_BASE_URL=https://api.example.com/v1\nPORTFOLIO_AI_MODEL=&lt;your model ID&gt;\n" : ""}${provider.key}=&lt;your key&gt;</code></pre>
          <p><a href="${byokGuide}">Vercel, self-hosted and local preview instructions</a></p>
        </li>
        <li>
          <strong>Try an answer</strong>
          <p>When this page shows your configured model, <a href="/">ask about a page in your portfolio</a> and check its sources. Check your provider dashboard for the test call. The assistant falls back to content-based answers when the model is unavailable or its quota is reached.</p>
        </li>
      </ol>
    </section>
    ${status.modelStatus !== "off" ? `<section class="detail-copy" aria-labelledby="ai-lifecycle-title">
      <h2 id="ai-lifecycle-title">Rotate a key or turn AI off</h2>
      <p>To rotate a key, repeat setup with the replacement key and verify a cited answer. On Vercel, promote the verified candidate before revoking the previous key.</p>
      <p>To return to content-based answers, run <code>node scripts/setup-ai-model.mjs vercel --off</code> and verify the candidate before promotion. On a self-hosted server, run <code>node scripts/setup-ai-model.mjs local --off</code> and restart.</p>
      <p>If you used <code>--portfolio-url</code>, include it for each new candidate. Turning AI off leaves saved local keys and older Vercel deployment credentials in place. Revoke retired keys at the provider, remove unused local keys, and protect or remove obsolete deployments.</p>
    </section>` : ""}
    <section class="detail-copy" aria-labelledby="ai-controls-title">
      <h2 id="ai-controls-title">AI usage protections</h2>
      <p><strong>Required.</strong> Keep the key on the server and restrict who can change deployment settings. Built-in access checks and model request limits apply automatically.</p>
      <p><strong>Recommended.</strong> Use a dedicated provider key, enable usage alerts and apply per-IP edge rate limits for public traffic. Built-in limits reset when an instance restarts and are counted separately by each instance.</p>
      <p><strong>Optional.</strong> Add a shared quota or custom budget with Supabase or PostgreSQL. Without a shared quota, the app has no deployment-wide limit on model calls or estimated spending.</p>
      <p><a href="${setupPath("usage-controls")}">View usage controls</a> · <a href="${modelGuide}">Advanced model settings</a></p>
    </section>`;
}

function setupTopicContent(status: SetupStatus, topic: SetupTopic, requestedProvider: unknown, sourceGuide: string) {
  const docs = `${sourceGuide}/docs`;
  switch (topic) {
    case "website":
      return `
        <section aria-labelledby="installation-title">
          <h2 id="installation-title">Install the chat</h2>
          ${installationSteps(status, true)}
        </section>
        <section class="detail-copy" aria-labelledby="website-settings-title">
          <h2 id="website-settings-title">Website integration settings</h2>
          <p>The embed script is tied to your portfolio's website address. To move the chat to another site, update <code>PORTFOLIO_SITE_ORIGIN</code> and redeploy.</p>
          <p><a href="${docs}/integration.md#hosted-setup">Open the website integration guide</a></p>
        </section>`;
    case "ai-answers":
      return modelSetup(status, requestedProvider, sourceGuide);
    case "smarter-search": {
      const search = searchLabels[status.retrieval];
      return `
        <section class="detail-copy" aria-labelledby="search-settings-title">
          <h2 id="search-settings-title">Search settings</h2>
          <p>Current search mode: <strong>${search.label}</strong><span class="technical-label">${search.technical}</span></p>
          <p>Hybrid Search uses matching words and meanings. It uses local embeddings and runs without an external model API.</p>
          <p>Set <code>PORTFOLIO_RETRIEVAL_MODE=hybrid</code> and redeploy. Hybrid Search uses additional build and hosting resources.</p>
          <p><a href="${docs}/integration.md#hosting-limits-and-retrieval">Open the search setup guide</a></p>
        </section>`;
    }
    case "usage-controls":
      return `
        <section class="detail-copy" aria-labelledby="usage-settings-title">
          <h2 id="usage-settings-title">Usage settings<span class="technical-label">Shared Quota</span></h2>
          <p>${answerPresentation[status.modelStatus].costStatus}</p>
          <p>${quotaStatusText(status.connections)}</p>
          <p>Request limits cap the number of calls. Supabase and PostgreSQL can also reserve an estimated cost per call against an app budget. Your model provider determines the actual bill and any provider-side spending cap.</p>
          <p>Hosting and database charges depend on those services' plans.</p>
          <p><a href="${docs}/security.md#protect-requests-and-model-spending">Open the usage and budget guide</a> · <a href="${setupPath("ai-answers")}">See the AI answer setup steps</a></p>
        </section>`;
    case "question-saving": {
      const { questionLoggingStatus } = status.connections;
      return `
        <section class="detail-copy" aria-labelledby="logging-settings-title">
          <h2 id="logging-settings-title">Question saving settings<span class="technical-label">Question Logging</span></h2>
          <p>${loggingPresentation[questionLoggingStatus].description}</p>
          <p>Question logging requires a Supabase project. ${questionLoggingStatus === "configured" ? "Verify with a test question before relying on saved records." : "You can set it up with either answer mode."}</p>
          <p>Tell visitors what you save, restrict access to the records, and set a retention period.</p>
          <p><a href="${docs}/advanced-setup.md#question-logging">Open the question logging guide</a></p>
        </section>`;
    }
    case "knowledge":
      return assistantKnowledge(status, true);
  }
}

export function renderSetup(status?: SetupStatus, page: SetupPage = "home", requestedProvider?: string | null) {
  const sourceRevision = process.env.PORTFOLIO_AI_SOURCE_REVISION ?? "";
  const revision = /^[a-f0-9]{40}$/u.test(sourceRevision) ? sourceRevision : releasedDocsRef;
  const sourceGuide = `${repository}/blob/${revision}`;
  const docs = `${sourceGuide}/docs`;
  const title = page === "home" ? "Setup" : setupTopicTitles[page];
  const view = status && (page === "home" ? readyView(status) : `
    <header class="intro"><h1>${escapeHtml(title)}</h1></header>
    ${setupTopicContent(status, page, requestedProvider, sourceGuide)}`);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)} · Portfolio AI Kit</title>
  <style>${styles}</style>
</head>
<body>
  <main>
    <p class="brand">Portfolio AI Kit</p>
    ${page === "home" ? "" : `<a class="setup-link back-link" href="/setup">Back to setup</a>`}
    ${view || `
      <h1>Your assistant is unavailable</h1>
      <p class="site-line">Check your portfolio’s address in your deployment settings and review the build log.</p>
      <p class="site-line"><a href="${docs}/integration.md#hosted-setup">Open the setup guide</a></p>`}
    ${status ? `<footer class="footer-links">
      <a href="${docs}/integration.md#hosted-setup">Documentation</a>
      <a href="${docs}/security.md">Security &amp; Privacy</a>
      <a href="${repository}">GitHub</a>
    </footer>` : ""}
  </main>
  ${status && (page === "home" || page === "website") ? `<script>${setupScript}</script>` : ""}
</body>
</html>`;
}
