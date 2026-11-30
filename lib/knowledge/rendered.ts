import type { Browser, Page, ResponseForRequest } from "puppeteer";
import type { z } from "zod";
import { withAnonymousPortfolioPage } from "../../scripts/portfolio-knowledge/anonymous-browser.mjs";
import { knowledgeLanguage, knowledgePath, type KnowledgeSource, type VerifyPublishedDocument, type pageMetadata } from "./contract";
import { hasLegacyContact, legacyContactLinks, readPublishedLinks, type LinkSurface } from "./published-links";

function originUrl(origin: string, source: string) {
  const parsed = new URL(origin);
  if (!["https:", "http:"].includes(parsed.protocol) || origin !== parsed.origin ||
      (parsed.protocol === "http:" && !["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname))) {
    throw new Error("Expected an HTTPS origin or local build preview");
  }
  knowledgePath(source);
  return origin + source;
}

async function inspectPublishedPage(page: Page, language: string | undefined, title: string | undefined, options: {
  expected?: Parameters<VerifyPublishedDocument>[0]["sections"];
  localPreview?: boolean;
  includeLinks?: boolean;
} = {}) {
  return page.evaluate(({ language, title, expected, localPreview, includeLinks }) => {
    const observedLanguage = document.documentElement.lang.toLowerCase().split("-")[0];
    const robots = Array.from(document.querySelectorAll('meta[name="robots" i],meta[name="googlebot" i],meta[name="portfolioai" i]'));
    if ((language !== undefined && observedLanguage !== language) ||
        document.querySelector('[data-portfolio-access="protected"],input[type="password"]') ||
        robots.some(meta => /\b(?:noindex|none)\b/iu.test(meta.getAttribute("content") ?? ""))) {
      throw new Error("Source is protected, not indexed, or served in a different language");
    }
    const hidden = 'button,form,script,style,noscript,template,[hidden],[inert],[aria-hidden="true" i],[data-portfolio-access="protected"]';
    const navigation = 'nav,[role="navigation"]';
    const landmark = 'main,[role="main"]';
    const excluded = navigation + ',footer,[role="contentinfo"],' + hidden;
    const headings = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
    const regions = 'section,article,[role="region"],[role="article"]';
    const prose = 'p,li,blockquote,pre,figcaption,dt,dd,[role="listitem"]';
    const rows = 'tr,[role="row"]';
    const dom = {
      normalize(text: string) { return text.replace(/\s+/gu, " ").trim(); },
      title(text: string) { return text.slice(0, 200).replace(/[\ud800-\udbff]$/u, "").trimEnd(); },
      visible(node: HTMLElement, selectors = excluded) {
        return !node.closest(selectors) && node.getClientRects().length > 0 &&
          node.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true });
      },
      runs(scope: HTMLElement, selectors = excluded) {
        // An element's innerText can fall back to hidden textContent. Read
        // rendered text ranges and keep excluded descendants out of both adapters.
        const runs: Array<{ block: HTMLElement; text: string }> = [];
        if (!this.visible(scope, selectors)) return runs;
        const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        let previousVisualBlock: HTMLElement | undefined;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const parent = node.parentElement;
          if (!parent || !this.visible(parent, selectors)) continue;
          range.selectNodeContents(node);
          if (!range.getClientRects().length) continue;
          const semantic = parent.closest<HTMLElement>(headings) ?? parent.closest<HTMLElement>(rows) ?? parent.closest<HTMLElement>(prose);
          let visualBlock: HTMLElement = parent;
          while (visualBlock !== scope && visualBlock.parentElement) {
            const display = getComputedStyle(visualBlock).display;
            if (display !== "inline" && !(semantic && display.startsWith("inline"))) break;
            visualBlock = visualBlock.parentElement;
          }
          const link = parent.closest<HTMLElement>("a[href]");
          const standaloneLink = link?.parentElement === scope && (visualBlock === scope || visualBlock === link);
          const block = semantic && scope.contains(semantic) ? semantic : standaloneLink ? link : visualBlock;
          const previous = runs.at(-1);
          const text = node.textContent ?? "";
          if (previous?.block === block) previous.text += (previousVisualBlock === visualBlock ? "" : " ") + text;
          else runs.push({ block, text });
          previousVisualBlock = visualBlock;
        }
        return runs.map(({ block, text }) => ({ block, text: this.normalize(text) })).filter(run => run.text);
      },
      text(scope: HTMLElement, selectors = excluded) {
        return this.runs(scope, selectors).map(run => run.text).join(" ");
      },
      anchor(node: HTMLElement | null) {
        const id = node?.id;
        return node && id && this.visible(node) && /^[A-Za-z0-9_-]{1,160}$/u.test(id) &&
          document.querySelectorAll("#" + CSS.escape(id)).length === 1 ? id : null;
      },
      region(node: HTMLElement, main: HTMLElement) {
        const region = node.closest<HTMLElement>(regions);
        return region && main.contains(region) ? region : main;
      },
      linkSurface(scope: HTMLElement, selectors = excluded): LinkSurface {
        const anchors = Array.from(scope.querySelectorAll<HTMLAnchorElement>("a[href]")).flatMap(link => {
          const raw = link.getAttribute("href")?.trim();
          if (!raw || raw.startsWith("#") || !this.visible(link, selectors)) return [];
          const label = link.getAttribute("aria-label")?.trim() || this.text(link, selectors) || link.title.trim() ||
            link.querySelector("img[alt]")?.getAttribute("alt") || link.querySelector("svg > title")?.textContent || "";
          return [{ label, href: link.href }];
        });
        return { anchors, text: this.text(scope, selectors) };
      },
    };

    const main = Array.from(document.querySelectorAll<HTMLElement>(landmark)).find(node => dom.visible(node));
    if (!main) throw new Error("Missing visible public main content");
    const runs = dom.runs(main);
    const documentTitle = dom.title(dom.normalize(document.title));
    const firstHeading = runs.find(({ block }) => block.matches(headings))?.text;
    const pageTitle = title ?? dom.title(firstHeading || documentTitle);
    const project = main.getAttribute("data-portfolio-project");

    type Section = { title: string; anchor: string | null; lines: string[] };
    const preamble: Section = { title: pageTitle, anchor: null, lines: [] };
    const capturedSections = [preamble];
    const current = new Map<HTMLElement, Section>();
    let previousSection: Section | undefined;
    for (const { block, text } of runs) {
      let region = dom.region(block, main);
      if (block.matches(headings)) {
        const anchor = dom.anchor(block) ?? (!current.has(region) && region !== main ? dom.anchor(region) : null);
        const section = { title: dom.title(text), anchor, lines: [] };
        current.set(region, section);
        capturedSections.push(section);
        previousSection = section;
      } else {
        // Bare links under the landmark are captured separately as destinations.
        // Inline links and links with a containing section keep their context.
        if (block.parentElement === main && block.matches("a[href]")) {
          previousSection = undefined;
          continue;
        }
        while (!current.has(region) && region !== main) region = dom.region(region.parentElement ?? main, main);
        let section = current.get(region) ?? preamble;
        if (section.lines.length && section !== previousSection) {
          // Text after a nested article or section is a separate passage.
          // Joining it to earlier text could certify an invented selection.
          section = { title: dom.title(text), anchor: null, lines: [] };
          current.set(region, section);
          capturedSections.push(section);
        }
        section.lines.push(text);
        previousSection = section;
      }
    }

    let linkSurfaces: LinkSurface[] = [];
    if (includeLinks) {
      const footers = Array.from(document.querySelectorAll<HTMLElement>("footer,[role=contentinfo]"))
        .filter(footer => !footer.closest(landmark + ",article,aside," + navigation) && dom.visible(footer, hidden));
      linkSurfaces = [dom.linkSurface(main), ...footers.map(footer => dom.linkSurface(footer, navigation + "," + hidden))];
    }

    if (expected) {
      const mainText = runs.map(run => run.text).join(" ");
      const byAnchor = new Map(capturedSections.filter(section => section.anchor).map(section => [section.anchor, section]));
      const missing = expected.find(({ anchor, text, title }) => {
        let published: string;
        if (anchor) {
          const candidates = document.querySelectorAll("#" + CSS.escape(anchor));
          const target = candidates[0];
          if (candidates.length !== 1 || !(target instanceof HTMLElement) || !main.contains(target) || !dom.visible(target)) return true;
          const captured = byAnchor.get(anchor);
          if (captured && captured.title === title && dom.normalize(captured.lines.join("\n")) === dom.normalize(text)) return false;
          published = dom.text(target);
          if (/^H[1-6]$/u.test(target.tagName)) {
            for (let sibling = target.nextElementSibling; sibling instanceof HTMLElement; sibling = sibling.nextElementSibling) {
              if (/^H[1-6]$/u.test(sibling.tagName) && sibling.tagName <= target.tagName) break;
              published += " " + dom.text(sibling);
            }
          }
        } else {
          published = mainText;
        }
        const normalized = dom.normalize(published);
        const matchesTitle = normalized.includes(dom.normalize(title)) || (localPreview && !anchor && title === documentTitle);
        return !matchesTitle ||
          !text.split(/\r?\n/u).filter(line => line.trim()).every(line => normalized.includes(dom.normalize(line)));
      });
      return { missing: missing?.title ?? null, sections: [], linkSurfaces, observedLanguage, pageTitle, project };
    }

    // A preamble and a repeated heading can share a title and page-level link.
    const sections = capturedSections.filter(section => section.lines.length)
      .map(({ title, anchor, lines }) => ({ title, anchor, text: lines.join("\n") }));
    const pageSections = new Map<string, (typeof sections)[number]>();
    const merged = [];
    for (const section of sections) {
      const previous = section.anchor ? undefined : pageSections.get(section.title);
      if (previous) {
        previous.text += "\n" + section.title + "\n" + section.text;
        continue;
      }
      merged.push(section);
      if (!section.anchor) pageSections.set(section.title, section);
    }
    return { missing: null, sections: merged, linkSurfaces, observedLanguage, pageTitle, project };
  }, { language, title, ...options });
}

type CaptureMode = "published" | "local-preview" | "hosted";
type LoadResource = (url: string) => Promise<Partial<ResponseForRequest>>;

export function verifyInBrowser(browser: Browser, origin: string, mode: CaptureMode = "published", loadResource?: LoadResource): VerifyPublishedDocument {
  return document => withAnonymousPortfolioPage(browser, origin, originUrl(origin, document.page.url),
    page => verifyPublishedPage(page, origin, document, mode), mode, loadResource);
}

export async function verifyPublishedPage(page: Page, origin: string, { page: source, sections }: Parameters<VerifyPublishedDocument>[0], mode: CaptureMode) {
  const { missing, linkSurfaces } = await inspectPublishedPage(page, source.language, source.title, {
    expected: sections, localPreview: mode !== "published", includeLinks: source.publicLinks?.length !== 0 || Boolean(source.publicContacts),
  });
  if (missing) throw new Error("Source text or section anchor is not visible in the published page: " + source.url);
  const published = readPublishedLinks(linkSurfaces, origin, source.language);
  if (source.publicLinks?.some(link => !published.some(actual => actual.href === link.href && actual.label === link.label)) ||
      legacyContactLinks(source.publicContacts, source.language).some(link => !hasLegacyContact(link, published))) {
    throw new Error("Link is not visible in the published page: " + source.url);
  }
  return published;
}

export async function capturePublishedSource(browser: Browser, origin: string, metadata: z.input<typeof pageMetadata>,
  mode: CaptureMode = "published", loadResource?: LoadResource): Promise<KnowledgeSource> {
  const url = originUrl(origin, metadata.url);
  return withAnonymousPortfolioPage(browser, origin, url, async (page: Page): Promise<KnowledgeSource> => {
    const { sections } = await inspectPublishedPage(page, metadata.language, metadata.title);
    return { access: "public", format: "rendered", page: metadata, sections };
  }, mode, loadResource);
}

export async function captureLocalPreviewSource(browser: Browser, origin: string, sourcePath: string): Promise<KnowledgeSource> {
  return captureSiteSource(browser, origin, sourcePath, "local-preview");
}

export async function captureSiteSource(browser: Browser, origin: string, sourcePath: string, mode: CaptureMode, loadResource?: LoadResource): Promise<KnowledgeSource> {
  const url = originUrl(origin, sourcePath);
  return withAnonymousPortfolioPage(browser, origin, url,
    (page: Page) => captureSitePage(page, sourcePath), mode, loadResource);
}

export async function captureSitePage(page: Page, sourcePath: string): Promise<KnowledgeSource> {
  const { observedLanguage, pageTitle: title, project, sections } = await inspectPublishedPage(page, undefined, undefined);
  const language = knowledgeLanguage.parse(observedLanguage);
  const projectId = project ?? /^\/(?:projects|work|case-studies)\/([^/]+)$/u.exec(knowledgePath(sourcePath))?.[1] ?? null;
  return {
    access: "public", format: "rendered",
    page: { url: sourcePath, title, language, kind: projectId === null ? "page" : "case-study", projectId },
    sections,
  };
}
