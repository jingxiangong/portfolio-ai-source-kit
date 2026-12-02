import type { Browser, Page, ResponseForRequest } from "puppeteer";
import { buildKnowledgeCorpus, knowledgeLanguage, knowledgePath, normalizeKnowledgeSource, validateSourcePlan, type KnowledgeSource } from "../../lib/knowledge/contract";
import { hostedPathExcluded, hostedPortfolioOrigin } from "../../lib/knowledge/hosted-origin";
import type { PublicLink } from "../../lib/knowledge/published-links";
import { captureSitePage, verifyPublishedPage } from "../../lib/knowledge/rendered";
import { localPreviewOrigin, withAnonymousPortfolioPage } from "./anonymous-browser.mjs";
import { HostedResourceHttpError } from "./hosted-resource.mts";
import { crawlerUserAgent, parseRobotsPolicy } from "./robots-policy";

type LoadResource = (url: string) => Promise<Partial<ResponseForRequest>>;
type Candidate = { source: Extract<KnowledgeSource, { access: "public" }>; sections: number; links: PublicLink[] };

const skipReason = {
  restricted: "Restricted or utility route.",
  excluded: "Excluded by the portfolio configuration.",
  robots: "Disallowed by robots.txt.",
  url: "Unsupported page URL.",
  query: "Unsupported query parameters on this link (values omitted).",
  noindex: "Excluded by noindex.",
  protected: "Protected page or login required.",
  language: "Unsupported or missing HTML language (supported: en, zh, ja).",
  text: "No readable text in a visible <main>.",
  html: "Expected an HTML page.",
  access: "Direct anonymous access failed (expected HTTP 200 without redirect).",
  timeout: "Page did not load in time.",
  duplicate: "Duplicate case study for the same project and language.",
  languageMismatch: "Page language does not match its URL.",
  metadata: "Invalid page or section metadata.",
} as const;

type SkipReason = typeof skipReason[keyof typeof skipReason];
type Inspection = { links: string[]; limitReached?: boolean } & ({ source: Candidate } | { reason: SkipReason });
type DiscoveryReport = {
  candidates: { path: string; title: string; language: Candidate["source"]["page"]["language"]; sections: number }[];
  skipped: { path: string; reason: SkipReason }[];
  limitReached: boolean;
};

const maxPages = 50;
const maxSitemaps = 8;
const batchSize = 4;
const maxMetadataBytes = 1024 * 1024;
const utilityRoute = /^\/(?:admin|account|auth|dashboard|drafts?|login|logout|preview|register|settings|sign-?in|sign-?out|sign-?up)(?:\/|$)/iu;
const sitemapPath = /^\/(?:[a-z0-9_-]+\/)*(?:[a-z0-9._-]+\.xml|sitemap(?:[-_][a-z0-9_-]+)?)$/iu;
const reservedPath = /^\/(?:api|_next|private|\.portfolio-knowledge)(?:\/|$)/iu;
const redirectStatuses = [301, 302, 303, 307, 308];

function sameOriginUrl(value: string, origin: string, base = origin) {
  try {
    const url = new URL(value, base);
    if ((url.protocol === "https:" || url.protocol === "http:") && url.origin === origin && !url.username && !url.password) return url;
  } catch { /* A malformed link is not a candidate. */ }
}

function pagePath(value: string, origin: string) {
  const url = sameOriginUrl(value, origin);
  if (!url) return;
  const pathname = url.pathname;
  if (utilityRoute.test(pathname) || reservedPath.test(pathname)) return { path: pathname, reason: skipReason.restricted };
  if (url.search) {
    const language = url.searchParams.get("lang");
    if (url.search !== `?lang=${language}` || !knowledgeLanguage.safeParse(language).success) {
      return { path: pathname, reason: skipReason.query };
    }
  }
  const path = pathname + url.search;
  try {
    knowledgePath(path);
    return { path };
  } catch {
    return { path: pathname, reason: skipReason.url };
  }
}

function resourceHttpError(resource: Partial<ResponseForRequest>) {
  const location = Object.entries(resource.headers ?? {}).find(([name]) => name.toLowerCase() === "location")?.[1];
  return new HostedResourceHttpError(resource.status ?? 0, Array.isArray(location) ? location[0] : location);
}

async function hostedPagePath(origin: string, path: string, loadResource: LoadResource) {
  const request = new URL(path, origin);
  if (request.pathname === "/") return path;
  let error: HostedResourceHttpError;
  try {
    const result = await loadResource(request.href);
    if (result.status === 200) return path;
    error = resourceHttpError(result);
  } catch (cause) {
    if (!(cause instanceof HostedResourceHttpError)) throw cause;
    error = cause;
  }
  if (!redirectStatuses.includes(error.status) || !error.location) return path;

  // Keep the browser's exact navigation rule. Resolve one same-origin
  // redirect only when the final slash is the sole change.
  const destination = sameOriginUrl(error.location, origin, request.href);
  const alternate = request.pathname.endsWith("/") ? request.pathname.slice(0, -1) : request.pathname + "/";
  return destination?.pathname === alternate && destination.search === request.search && !destination.hash
    ? alternate + destination.search
    : path;
}

async function readMetadata(url: string, contentType: RegExp, loadResource?: LoadResource) {
  if (loadResource) {
    const resource = await loadResource(url);
    if (resource.status !== 200) throw resourceHttpError(resource);
    if (!contentType.test(resource.contentType ?? "") || !resource.body) return "";
    if (Buffer.byteLength(resource.body) > maxMetadataBytes) throw new Error("Metadata size limit exceeded");
    return typeof resource.body === "string" ? resource.body : Buffer.from(resource.body).toString("utf8");
  }

  const response = await fetch(url, {
    redirect: "manual", signal: AbortSignal.timeout(5_000), headers: { "User-Agent": crawlerUserAgent },
  });
  if (response.status !== 200 || !contentType.test(response.headers.get("content-type") ?? "")) {
    await response.body?.cancel();
    if (response.status !== 200) throw new HostedResourceHttpError(response.status, response.headers.get("location") ?? undefined);
    return "";
  }
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return Buffer.concat(chunks).toString("utf8");
    bytes += value.byteLength;
    if (bytes > maxMetadataBytes) {
      await reader.cancel();
      throw new Error("Metadata size limit exceeded");
    }
    chunks.push(value);
  }
}

async function readRobots(origin: string, loadResource?: LoadResource) {
  let url = origin + "/robots.txt";
  for (let redirects = 0; redirects <= 5; redirects++) {
    try {
      return parseRobotsPolicy(await readMetadata(url, /^text\/plain(?:;|$)/iu, loadResource));
    } catch (error) {
      if (error instanceof HostedResourceHttpError) {
        if (error.status === 404 || error.status === 410) return parseRobotsPolicy("");
        if (redirectStatuses.includes(error.status) && error.location) {
          const destination = sameOriginUrl(error.location, origin, url);
          if (destination && !destination.search && !destination.hash && destination.href.length <= 1024 &&
              !reservedPath.test(destination.pathname) && !utilityRoute.test(destination.pathname)) {
            url = destination.href;
            continue;
          }
        }
      }
      const status = error instanceof HostedResourceHttpError && error.status ? ` (HTTP ${error.status})` : "";
      throw new Error(`Automatic discovery could not read robots.txt from the configured site${status}`);
    }
  }
  throw new Error("Automatic discovery stopped after too many robots.txt redirects");
}

async function readSitemaps(browser: Browser, origin: string, robots: Awaited<ReturnType<typeof readRobots>>,
  offerLink: (value: string) => void, loadResource?: LoadResource) {
  const sitemaps = new Set<string>();
  let limitReached = false;
  function queue(value: string) {
    const url = sameOriginUrl(value, origin);
    if (url && !url.hash && !url.search && url.href.length <= 1024 && sitemapPath.test(url.pathname) &&
        !reservedPath.test(url.pathname) && !utilityRoute.test(url.pathname) && robots.allows(url.pathname) && !sitemaps.has(url.href)) {
      if (sitemaps.size >= maxSitemaps) { limitReached = true; return; }
      sitemaps.add(url.href);
    }
  }

  queue("/sitemap.xml");
  for (const sitemap of robots.sitemaps) queue(sitemap);
  if (!sitemaps.size) return false;

  const context = await browser.createBrowserContext();
  try {
    const page = await context.newPage();
    const pending = sitemaps.values();
    for (const url of pending) {
      const xml = await readMetadata(url, /^(?:application\/xml|text\/xml|text\/plain)(?:;|$)/iu, loadResource).catch(() => "");
      if (!xml || /<!DOCTYPE/iu.test(xml)) continue;
      const sitemap = await page.evaluate((source, limit) => {
        const root = new DOMParser().parseFromString(source, "application/xml").documentElement;
        const index = root.localName === "sitemapindex";
        const locations: string[] = [];
        if (index || root.localName === "urlset") for (const child of root.children) {
          if (child.localName !== (index ? "sitemap" : "url")) continue;
          const location = Array.from(child.children).find(item => item.localName === "loc")?.textContent?.trim();
          if (!location) continue;
          if (locations.length >= limit) return { index, locations, limitReached: true };
          locations.push(location);
        }
        return { index, locations, limitReached: false };
      }, xml, maxPages * 4);
      limitReached ||= sitemap.limitReached;
      for (const location of sitemap.locations) {
        if (sitemap.index) queue(location);
        else offerLink(location);
      }
    }
  } finally {
    await context.close();
  }
  return limitReached;
}

async function inspectCandidate(browser: Browser, origin: string, path: string, loadResource?: LoadResource): Promise<Inspection> {
  const mode = loadResource ? "hosted" : "local-preview";
  return withAnonymousPortfolioPage(browser, origin, origin + path, async (page: Page, headers): Promise<Inspection> => {
    const details = await page.evaluate((limit, headerFlags) => {
      const flags = Array.from(document.querySelectorAll('meta[name="robots" i],meta[name="googlebot" i],meta[name="portfolioai" i]'))
        .map(meta => meta.getAttribute("content") ?? "").join(" ");
      const links: string[] = [];
      const language = document.documentElement.lang.toLowerCase().split("-")[0];
      if (/\b(?:noindex|none)\b/iu.test(flags)) return { links, language, blocked: "noindex" } as const;
      if (document.querySelector('[data-portfolio-access="protected"], input[type="password"]')) return { links, language, blocked: "protected" } as const;
      if (/\bnofollow\b/iu.test(`${flags} ${headerFlags}`)) return { links, language };
      for (const link of document.querySelectorAll<HTMLAnchorElement>("a[href]")) {
        if (link.closest('[download],[rel~="nofollow" i],[hidden],[inert],[aria-hidden="true" i]') ||
            !link.getClientRects().length ||
            !link.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) continue;
        if (!link.href) continue;
        if (links.length >= limit) return { links, language, limitReached: true };
        links.push(link.href);
      }
      return { links, language };
    }, maxPages * 4, headers["x-robots-tag"] ?? "");
    const { links, limitReached } = details;
    const result = { links, limitReached };
    if (details.blocked) return { ...result, reason: skipReason[details.blocked] };
    if (!knowledgeLanguage.safeParse(details.language).success) return { ...result, reason: skipReason.language };
    try {
      const rendered = await captureSitePage(page, path);
      if (rendered.access === "public" && rendered.format === "rendered" &&
          Array.isArray(rendered.sections) && !rendered.sections.length) return { ...result, reason: skipReason.text };
      if (rendered.access === "protected") return { ...result, reason: skipReason.protected };
      const normalized = normalizeKnowledgeSource(rendered);
      if (normalized.access === "protected") return { ...result, reason: skipReason.protected };
      const publishedLinks = await verifyPublishedPage(page, origin, normalized, mode);
      const source = { access: "public", format: "rendered", page: normalized.page, sections: normalized.sections } as const;
      return { ...result, source: { source, sections: normalized.sections.length, links: publishedLinks } };
    } catch (error) {
      if (error instanceof Error && error.message.includes("Missing visible public main content")) return { ...result, reason: skipReason.text };
      if (error instanceof Error && error.message === "Source URL language does not match metadata") return { ...result, reason: skipReason.languageMismatch };
      return { ...result, reason: skipReason.metadata };
    }
  }, mode, loadResource, {
    navigationTimeout: 8_000, contentTimeout: 3_500, allowEmpty: true, requireHtml: true,
  });
}

function navigationReason(error: unknown): SkipReason {
  // Keep output independent of browser errors that can contain site-supplied URLs.
  if (error instanceof Error) {
    if (error.name === "TimeoutError") return skipReason.timeout;
    if (error.message === "Expected an HTML source") return skipReason.html;
    if (error.message === "Source is not indexed (X-Robots-Tag)") return skipReason.noindex;
  }
  return skipReason.access;
}

async function scanPortfolio(browser: Browser, value: string, loadResource?: LoadResource, excludePaths: readonly string[] = []) {
  const origin = loadResource ? hostedPortfolioOrigin(value) : localPreviewOrigin(value);
  const robots = await readRobots(origin, loadResource);
  const queued: string[] = [];
  const seen = new Set<string>();
  const accepted: Candidate[] = [];
  const skipped: DiscoveryReport["skipped"] = [];
  const rejectedLinks = new Set<string>();
  let limitReached = false;

  function restriction(path: string) {
    if (hostedPathExcluded(path, excludePaths)) return skipReason.excluded;
    if (!robots.allows(path)) return skipReason.robots;
  }

  function offerLink(value: string) {
    const candidate = pagePath(value, origin);
    if (!candidate) return;
    const { path } = candidate;
    const reason = candidate.reason ?? restriction(path);
    if (reason) {
      if (path.length > 240 || rejectedLinks.has(path)) return;
      if (rejectedLinks.size >= maxPages) { limitReached = true; return; }
      rejectedLinks.add(path);
      skipped.push({ path, reason });
      return;
    }
    if (seen.has(path)) return;
    if (queued.length >= maxPages) { limitReached = true; return; }
    seen.add(path);
    queued.push(path);
  }

  offerLink("/");
  const sitemapsLimited = await readSitemaps(browser, origin, robots, offerLink, loadResource);
  limitReached ||= sitemapsLimited;

  const loadAllowedResource = loadResource && ((value: string) => {
    const url = new URL(value);
    if (!robots.allows(url.pathname + url.search)) throw new Error("Resource disallowed by robots.txt");
    return loadResource(value);
  });

  async function inspect(path: string): Promise<Inspection> {
    const finalPath = loadAllowedResource ? await hostedPagePath(origin, path, loadAllowedResource) : path;
    const reason = pagePath(finalPath, origin)?.reason ?? restriction(finalPath);
    if (reason) return { links: [], reason };
    return inspectCandidate(browser, origin, finalPath, loadAllowedResource);
  }

  for (let index = 0; index < queued.length;) {
    const paths = queued.slice(index, index + batchSize);
    index += paths.length;
    const batch = await Promise.allSettled(paths.map(inspect));
    for (const [batchIndex, result] of batch.entries()) {
      const path = paths[batchIndex];
      if (result.status !== "fulfilled") {
        skipped.push({ path, reason: navigationReason(result.reason) });
        continue;
      }
      const inspection = result.value;
      limitReached ||= Boolean(inspection.limitReached);
      if ("source" in inspection) {
        if (accepted.some(candidate => candidate.source.page.url === inspection.source.source.page.url)) continue;
        try {
          validateSourcePlan([...accepted.map(candidate => candidate.source), inspection.source.source]);
          accepted.push(inspection.source);
        } catch (error) {
          const duplicateProject = error instanceof Error && error.message.startsWith("Duplicate case study for ");
          skipped.push({ path, reason: duplicateProject ? skipReason.duplicate : skipReason.metadata });
        }
      } else {
        skipped.push({ path, reason: inspection.reason });
      }
      for (const link of inspection.links) offerLink(link);
    }
  }
  const candidates = accepted.map(({ source: { page }, sections }) => ({ path: page.url, title: page.title, language: page.language, sections }));
  const comparePaths = (a: { path: string }, b: { path: string }) => a.path < b.path ? -1 : Number(a.path > b.path);
  const report = { candidates: candidates.sort(comparePaths), skipped: skipped.sort(comparePaths), limitReached };
  return { accepted, report, robots };
}

export async function discoverPortfolioSources(browser: Browser, value: string, loadResource?: LoadResource): Promise<DiscoveryReport> {
  return (await scanPortfolio(browser, value, loadResource)).report;
}

export async function buildDiscoveredCorpus(browser: Browser, origin: string, loadResource: LoadResource, excludePaths: readonly string[]) {
  const { accepted, report, robots } = await scanPortfolio(browser, origin, loadResource, excludePaths);
  if (!accepted.length) {
    throw new Error("Automatic discovery found no eligible public pages. Check the site's robots.txt, sitemap, and visible main content");
  }
  const pathIdentity = ({ pathname, search }: URL) => (pathname.replace(/\/$/u, "") || "/") + search;
  const protectedPaths = new Set(report.skipped.filter(({ reason }) => reason === skipReason.protected || reason === skipReason.noindex)
    .map(({ path }) => pathIdentity(new URL(path, origin))));
  const linksByPage = new Map(accepted.map(({ source, links }) => [source.page.url, links.filter(({ href }) => {
    const url = new URL(href, origin);
    if (url.origin !== origin) return true;
    const path = url.pathname + url.search;
    return !hostedPathExcluded(path, excludePaths) && !protectedPaths.has(pathIdentity(url)) &&
      !utilityRoute.test(url.pathname) && robots.allows(path);
  })]));
  const corpus = await buildKnowledgeCorpus(accepted.map(candidate => candidate.source), "hosted", async ({ page }) => linksByPage.get(page.url));
  return { corpus, report };
}
