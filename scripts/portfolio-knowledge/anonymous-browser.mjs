import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { parseEnv, promisify } from "node:util";
import puppeteer from "puppeteer";

// Launch with OS paths and locale settings instead of app and CI credentials.
export function browserEnvironment(env = process.env) {
  const keys = /^(?:PATH|SYSTEMROOT|SYSTEMDRIVE|WINDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|TEMP|TMP|TMPDIR|LANG|LC_ALL|FONTCONFIG_PATH|LD_LIBRARY_PATH|XDG_RUNTIME_DIR)$/iu;
  return Object.fromEntries(Object.entries(env).filter(([name]) => keys.test(name)));
}

function hasCaptureCredentials(env) {
  const name = /^(?:OPENAI_API_KEY|AI_GATEWAY_API_KEY|QWEN_API_KEY|SUPABASE_(?:SECRET_KEY|SERVICE_ROLE_KEY)|PORTFOLIO_.*(?:_KEY|_TOKEN))$/iu;
  return Object.entries(env).some(([key, value]) => name.test(key) && value?.trim());
}

/** @param {string[]} [extraArgs] */
export async function launchBrowser(extraArgs = []) {
  if ((process.env.VERCEL || process.env.VERCEL_ENV) && process.platform === "linux" && !process.env.PUPPETEER_EXECUTABLE_PATH) {
    const credentialsError = "Serverless browser capture requires a build without model, database or assistant access credentials";
    if (hasCaptureCredentials(process.env)) throw new Error(credentialsError);
    for (const file of [".env", ".env.local", ".env.production", ".env.production.local"]) {
      const local = await readFile(file, "utf8").catch(error => {
        if (error.code !== "ENOENT") throw error;
        return "";
      });
      if (hasCaptureCredentials(parseEnv(local))) throw new Error(credentialsError);
    }
    const env = browserEnvironment();
    const installer = fileURLToPath(new URL("./install-hosted-chrome.sh", import.meta.url));
    const { stdout } = await promisify(execFile)("bash", [installer], { env });
    return puppeteer.launch({
      headless: true, executablePath: stdout.trim(), env,
      args: ["--no-sandbox", "--disable-setuid-sandbox", ...extraArgs],
    });
  }
  const executablePath = await puppeteer.executablePath();
  if (!existsSync(executablePath) && !process.env.PUPPETEER_EXECUTABLE_PATH &&
      !/^(1|true)$/iu.test(process.env.PUPPETEER_SKIP_DOWNLOAD ?? "")) {
    // Some npm setups block dependency install scripts. Use the browser version
    // pinned by the existing Puppeteer dependency in that case.
    const cli = fileURLToPath(new URL("../../node_modules/puppeteer/lib/puppeteer/node/cli.js", import.meta.url));
    const install = spawn(process.execPath, [cli, "browsers", "install", "chrome"], {
      env: { ...browserEnvironment(), PUPPETEER_CACHE_DIR: process.env.PUPPETEER_CACHE_DIR },
      stdio: "inherit", windowsHide: true,
    });
    const [code] = await once(install, "exit");
    if (code !== 0) throw new Error("Puppeteer Chrome installation failed");
  }
  const options = {
    headless: /** @type {const} */ (true),
    env: browserEnvironment(),
    args: extraArgs,
  };
  try {
    return await puppeteer.launch(options);
  } catch (error) {
    // Respect explicit browser selection; otherwise a damaged downloaded
    // Windows Chromium can fall back to an installed system browser.
    if (process.platform !== "win32" || process.env.PUPPETEER_EXECUTABLE_PATH) throw error;
    const roots = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA].filter(Boolean);
    const candidates = roots.flatMap(root => [join(root, "Google", "Chrome", "Application", "chrome.exe"), join(root, "Microsoft", "Edge", "Application", "msedge.exe")]);
    for (const candidate of candidates.filter(existsSync)) {
      try { return await puppeteer.launch({ ...options, executablePath: candidate }); } catch { /* Try the next installed browser. */ }
    }
    throw error;
  }
}

export function localPreviewOrigin(value) {
  let url;
  try { url = new URL(value); } catch { /* Report the expected input below. */ }
  if (!url || url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port || url.origin !== value) {
    throw new Error("Use a local preview origin such as http://127.0.0.1:5173");
  }
  return url.origin;
}

/**
 * @template T
 * @param {import("puppeteer").Browser} browser
 * @param {string} origin
 * @param {string} url
 * @param {(page: import("puppeteer").Page, headers: Record<string, string>) => T | Promise<T>} visitPage
 * @param {"published" | "local-preview" | "hosted"} [mode]
 * @param {(url: string) => Promise<Partial<import("puppeteer").ResponseForRequest>>} [loadResource]
 * @param {{ navigationTimeout?: number, contentTimeout?: number, allowEmpty?: boolean, requireHtml?: boolean }} [options]
 */
export async function withAnonymousPortfolioPage(browser, origin, url, visitPage, mode = "published", loadResource = undefined, options = {}) {
  const localPreview = mode === "local-preview";
  const renderedPage = localPreview || mode === "hosted";
  if (localPreview) localPreviewOrigin(origin);
  if (mode === "hosted" && typeof loadResource !== "function") throw new Error("Hosted capture requires a restricted resource loader");
  const context = await browser.createBrowserContext();
  try {
    const page = await context.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    await page.setRequestInterception(true);
    page.on("request", async (request) => {
      const destination = new URL(request.url());
      const allow = destination.origin === origin && request.method() === "GET" &&
        (request.isNavigationRequest() ? request.url() === url && request.frame() === page.mainFrame()
          : (renderedPage || destination.pathname.startsWith("/_next/static/")) && ["script", "stylesheet"].includes(request.resourceType()));
      try {
        if (!allow) await request.abort();
        else if (loadResource) await request.respond(await loadResource(request.url()));
        else await request.continue();
      } catch {
        if (!request.isInterceptResolutionHandled()) await request.abort().catch(() => {});
      }
    });
    const response = await page.goto(url, { waitUntil: "load", timeout: options.navigationTimeout ?? 30_000 });
    if (response?.status() !== 200 || page.url() !== url) throw new Error("Expected an anonymous HTTP 200 at the requested URL");

    const headers = response.headers();
    if (options.requireHtml && !/^(?:text\/html|application\/xhtml\+xml)(?:;|$)/iu.test(headers["content-type"] ?? "")) {
      throw new Error("Expected an HTML source");
    }
    if (/\b(?:noindex|none)\b/iu.test(headers["x-robots-tag"] ?? "")) {
      throw new Error("Source is not indexed (X-Robots-Tag)");
    }
    if (renderedPage) {
      await page.waitForFunction(() => {
        const excluded = 'nav,[role="navigation"],footer,[role="contentinfo"],button,form,script,style,noscript,template,' +
          '[hidden],[inert],[aria-hidden="true" i],[data-portfolio-access="protected"],h1,h2,h3,h4,h5,h6,[role="heading"]';
        const visible = { opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true };
        const main = [...document.querySelectorAll('main,[role="main"]')].find(element =>
          !element.closest(excluded) && element.getClientRects().length && element.checkVisibility(visible));
        if (!main) return false;
        const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const parent = node.parentElement;
          if (!node.textContent?.trim() || !parent || parent.closest(excluded) || !parent.checkVisibility(visible)) continue;
          range.selectNodeContents(node);
          if (range.getClientRects().length) return true;
        }
        return false;
      }, { timeout: options.contentTimeout ?? 10_000 }).catch(error => {
        if (!options.allowEmpty || error?.name !== "TimeoutError") throw error;
      });
    }
    return await visitPage(page, headers);
  } finally {
    await context.close();
  }
}
