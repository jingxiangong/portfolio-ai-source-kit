import { createHash } from "node:crypto";
import type { HostedModelStatus } from "./runtime";

type SetupStatus = {
  deploymentOrigin: string;
  origin: string;
  paths: string[];
  passages: number;
  snapshotBytes: number;
  builtAt?: string;
  retrieval: "keyword" | "hybrid";
  modelStatus: HostedModelStatus;
};

const modelGuide = "https://github.com/vincentlow02/portfolio-ai-source-kit/blob/main/docs/security.md#vercel-hobby-model-deployment";
const modelPresentation = {
  off: {
    label: "Off",
    explanation: "Model generation is disabled. The assistant answers with excerpts.",
  },
  "not-configured": {
    label: "Not configured",
    explanation: "Model generation is requested, but its runtime configuration is incomplete or unavailable in this environment.",
  },
  configured: {
    label: "Configured",
    explanation: "The runtime model configuration is available. Generated replies depend on quota and provider availability.",
  },
} satisfies Record<HostedModelStatus, { label: string; explanation: string }>;

const styles = `
  :root { color-scheme: light; font: 16px/1.5 system-ui, sans-serif; color: #252631; background: #f7f8fc; }
  * { box-sizing: border-box; }
  body { margin: 0; }
  main { max-width: 55rem; margin: 0 auto; padding: 3.5rem 1.5rem; }
  h1, h2, p, dl { margin: 0; }
  h1 { margin: .55rem 0 .75rem; font-size: clamp(2rem, 6vw, 3rem); line-height: 1.08; letter-spacing: -.045em; }
  h2 { font-size: 1.2rem; letter-spacing: -.025em; }
  dt, .label { color: #55596e; font-size: .875rem; }
  dd { margin: 0; font-weight: 600; }
  a { color: #4942a2; text-underline-offset: .19em; overflow-wrap: anywhere; }
  a:hover { color: #30297b; }
  :focus-visible { outline: 2px solid #4f45b3; outline-offset: 4px; }
  .brand { margin-bottom: 2rem; color: #41456a; font-weight: 750; }
  .intro { display: flex; justify-content: space-between; align-items: end; gap: 1.25rem; }
  .connected { display: grid; gap: .15rem; }
  .connected a { font-weight: 600; }
  .button, button { border: 1px solid #dadbeb; border-radius: .5rem; padding: .55rem .9rem; font: inherit; font-size: .875rem; font-weight: 650; cursor: pointer; white-space: nowrap; }
  .button { color: #fff; border-color: #4942a2; background: #4942a2; text-decoration: none; }
  .button:hover { color: #fff; background: #30297b; }
  button { color: #312b79; background: #fff; }
  button:hover { background: #f3f2fb; }
  .metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: .75rem; margin: 1.6rem 0 1rem; }
  .metrics div, section { background: #fff; border: 1px solid #e0e2ed; border-radius: .75rem; }
  .metrics div { min-width: 0; padding: .85rem 1rem; }
  .metrics dd { font-size: 1.25rem; }
  section { padding: 1.25rem; margin-top: 1rem; }
  section p { margin-top: .45rem; color: #55596e; }
  pre { margin: .9rem 0; padding: .85rem; background: #f4f5fa; border-radius: .5rem; white-space: pre-wrap; overflow-wrap: anywhere; user-select: all; }
  code { font: .875rem/1.6 ui-monospace, "Cascadia Mono", Consolas, monospace; }
  .copy-row { display: flex; align-items: center; gap: .75rem; flex-wrap: wrap; }
  .copy-row p { margin: 0; font-size: .875rem; }
  .details { display: flex; flex-wrap: wrap; gap: .6rem 1.5rem; margin: .65rem 0 1rem; }
  ul { padding: 0; margin: 0; list-style: none; }
  li { padding: .4rem 0; border-top: 1px solid #ebedf4; }
  @media (max-width: 36rem) {
    main { padding: 2rem 1rem; }
    .intro { align-items: start; flex-direction: column; }
    .metrics { gap: .4rem; }
    .metrics div { padding: .65rem; }
    .metrics dd { font-size: 1rem; }
    section { padding: 1rem; }
  }
`;

const copyScript = `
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
`;

function cspHash(source: string) {
  return `'sha256-${createHash("sha256").update(source).digest("base64")}'`;
}

export const setupContentPolicy = `default-src 'none'; style-src ${cspHash(styles)}; script-src ${cspHash(copyScript)}; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`;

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

function readyView(status: SetupStatus) {
  const script = `<script src="${status.deploymentOrigin}/embed.js" referrerpolicy="strict-origin" defer></script>`;
  const connectedOrigin = escapeHtml(status.origin);
  const updated = status.builtAt
    ? `<time datetime="${status.builtAt}">${utcDateTime.format(Date.parse(status.builtAt))} UTC</time>`
    : "Unavailable";
  const model = modelPresentation[status.modelStatus];
  return `
    <div class="intro">
      <div>
        <h1>Your assistant is ready</h1>
        <p class="connected"><span class="label">Connected website</span><a href="${connectedOrigin}">${escapeHtml(new URL(status.origin).hostname)}</a></p>
      </div>
      <a class="button" href="/">Test your assistant</a>
    </div>
    <dl class="metrics">
      <div><dt>Sources</dt><dd>${localeNumber.format(status.paths.length)}</dd></div>
      <div><dt>Retrieval</dt><dd>${status.retrieval === "hybrid" ? "Hybrid" : "Keyword"}</dd></div>
      <div><dt>Model</dt><dd>${model.label}</dd></div>
    </dl>
    <p class="label">${model.explanation} <a href="${modelGuide}">Model configuration guide</a></p>
    <section aria-labelledby="connect-title">
      <h2 id="connect-title">Connect your portfolio</h2>
      <p>Add this script to the site’s custom code or just before the closing <code>&lt;/body&gt;</code> tag.</p>
      <pre tabindex="0" aria-label="Embed code"><code id="embed-code">${escapeHtml(script)}</code></pre>
      <div class="copy-row">
        <button type="button" id="copy-embed" hidden>Copy embed code</button>
        <p id="copy-feedback" role="status"></p>
      </div>
    </section>
    <section aria-labelledby="sources-title">
      <h2 id="sources-title">Indexed sources</h2>
      <dl class="details">
        <div><dt>Passages</dt><dd>${localeNumber.format(status.passages)}</dd></div>
        <div><dt>Knowledge base size</dt><dd>${kibibytes.format(status.snapshotBytes / 1024)} KiB</dd></div>
        <div><dt>Last updated</dt><dd>${updated}</dd></div>
      </dl>
      <ul>${status.paths.map(path => `<li><a href="${connectedOrigin}${escapeHtml(path)}"><code>${escapeHtml(path)}</code></a></li>`).join("")}</ul>
    </section>
  `;
}

export function renderSetup(status?: SetupStatus) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Setup · Portfolio AI Kit</title>
  <style>${styles}</style>
</head>
<body>
  <main>
    <p class="brand">Portfolio AI Kit</p>
    ${status ? readyView(status) : `
      <h1>Your assistant is unavailable</h1>
      <p>Confirm your portfolio URL and check the knowledge build log in your deployment.</p>`}
  </main>
  ${status ? `<script>${copyScript}</script>` : ""}
</body>
</html>`;
}
