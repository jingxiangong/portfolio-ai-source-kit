import type { PortfolioChunk, PortfolioCorpus } from "../portfolio-knowledge";
import { isExcludedLink } from "../knowledge/link-url";
import type { parsePageContext } from "./b2";
import { isInternalSource, sourcePath } from "./engine-config";
import { isSubstantivePassage, isSubstantivePassageText } from "./retrieval";

type VerifiedSelection = { text: string; chunks: PortfolioChunk[]; substantive: boolean };
const normalize = (text: string) => text.normalize("NFC").replace(/\s+/gu, " ").trim();
const unspacedScript = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}。、！？「」『』（）]/u;
const unspacedStart = new RegExp("^" + unspacedScript.source, "u");
const unspacedEnd = new RegExp(unspacedScript.source + "$", "u");

function matchesInSection(chunks: PortfolioChunk[], text: string): VerifiedSelection | undefined {
  const heading = chunks[0].sectionTitle;
  const prefix = heading + "\n";
  const bodies = chunks.map(chunk => chunk.content.startsWith(prefix) ? chunk.content.slice(prefix.length) :
    chunk.content === heading ? "" : chunk.content);
  const parts = bodies.map(normalize);
  const hasSeparator = (index: number) => /^\s/u.test(bodies[index]) || /\s$/u.test(bodies[index - 1]);
  const storedSeparators = bodies.slice(1).some((_body, index) => hasSeparator(index + 1));
  // Ordinary splits omit their separator and greedily fill the preceding
  // chunk. A preserved space or a word that would have fit proves that the
  // publisher used its lossless tokenizer instead.
  const limit = 3000 - Buffer.byteLength(prefix);
  const losslessSplit = storedSeparators || bodies.slice(1).some((body, index) =>
    Buffer.byteLength(bodies[index]) + 1 + Buffer.byteLength(/^\S+/u.exec(body)?.[0] ?? "") <= limit);
  // Legacy chunks can represent either two long words or one split token.
  // Only treat a gap as typographic in scripts normally written without spaces.
  const optionalSeparator = (index: number) =>
    unspacedEnd.test(parts[index - 1]) && unspacedStart.test(parts[index]);
  const tolerateScriptSpacing = !losslessSplit && parts.slice(1).some((_part, index) => optionalSeparator(index + 1));
  for (const omitScriptSpacing of tolerateScriptSpacing ? [false, true] : [false]) {
    let passage = normalize(heading);
    const spans = parts.map((part, index) => {
      const separated = index === 0 || hasSeparator(index) ||
        (!losslessSplit && !(omitScriptSpacing && optionalSeparator(index)));
      if (part && separated) passage += " ";
      const start = passage.length;
      passage += part;
      return { start, end: passage.length };
    });
    const position = passage.indexOf(text);
    if (position < 0) continue;
    const end = position + text.length;
    const covered = chunks.filter((_chunk, index) => spans[index].start < end && spans[index].end > position);
    const selectedBody = text.slice(Math.max(0, spans[0].start - position));
    return {
      text,
      chunks: covered.length ? covered : [chunks[0]],
      substantive: Boolean(covered.length && isSubstantivePassageText(selectedBody) && covered.every(isSubstantivePassage)),
    };
  }
}

/** The client quote is a hint, never a source until it matches published corpus text. */
export function verifySelection(value: unknown, corpus: PortfolioCorpus, page: ReturnType<typeof parsePageContext>): VerifiedSelection {
  if (!value || typeof value !== "object" || Array.isArray(value) || !page) throw new Error("Invalid selection");
  const selection = value as Record<string, unknown>;
  if (Object.keys(selection).some(key => !["pagePath", "text", "sectionId"].includes(key)) ||
      (selection.pagePath !== page.path && (page.path === "/" || selection.pagePath !== page.path + "/")) ||
      typeof selection.text !== "string" || selection.text.trim().length < 3 || selection.text.length > 1200 ||
      (selection.sectionId !== null && selection.sectionId !== undefined && typeof selection.sectionId !== "string")) throw new Error("Invalid selection");
  const text = normalize(selection.text);
  const excluded = corpus.report.exclusions.map(entry => entry.pathname);
  const approvedPages = new Map(corpus.pages.filter(source => isInternalSource(source.url) && !isExcludedLink(source.url, excluded) &&
    sourcePath(source.url) === page.path && (!page.lang || source.language === page.lang))
    .map(source => [source.url, source.language]));
  const sections: PortfolioChunk[][] = [];
  let section: PortfolioChunk[] | undefined;
  for (const chunk of corpus.chunks) {
    if (approvedPages.get(chunk.sourceUrl.split("#")[0]) !== chunk.language || chunk.accessLevel !== "public" ||
        chunk.buildVersion !== corpus.contentHash || !isInternalSource(chunk.sourceUrl)) {
      section = undefined;
      continue;
    }
    const previous = section?.at(-1);
    // Corpus ordering is authoritative only within a section. Separate source
    // entries need not be contiguous in the original document.
    if (section && previous?.sourceUrl === chunk.sourceUrl && previous.language === chunk.language &&
        previous.sectionTitle === chunk.sectionTitle && previous.sectionId === chunk.sectionId && previous.projectId === chunk.projectId) {
      section.push(chunk);
    } else {
      section = [chunk];
      sections.push(section);
    }
  }
  let firstMatch: VerifiedSelection | undefined;
  for (const section of sections) {
    const match = matchesInSection(section, text);
    if (match && selection.sectionId && section[0].sectionId === selection.sectionId) return match;
    firstMatch ??= match;
  }
  if (!firstMatch) throw new Error("Selection not in public corpus");
  return firstMatch;
}

/** Attribute the selected quotation itself, without claiming it supports other statements. */
export function attachSelectedQuotation<T extends { answer: string; insufficient: boolean; sources: Array<{id: string; title: string; section: string; url: string; projectId: string | null}>; claims: Array<{text: string; evidenceKeys: string[]}> }>(
  response: T, selection: VerifiedSelection, evidenceKeys: string | string[],
  language: "en" | "zh" | "ja",
): T {
  const missing = selection.chunks.filter(chunk => !response.sources.some(source => source.id === chunk.chunkId));
  if (response.insufficient || !missing.length) return response;
  const labels = { en: "Selected text", zh: "选中的内容", ja: "選択した内容" };
  const text = `${labels[language]}: “${selection.text}”`;
  const sources = missing.map(chunk => ({ id: chunk.chunkId, title: chunk.pageTitle, section: chunk.sectionTitle, url: chunk.sourceUrl, projectId: chunk.projectId }));
  return { ...response, answer: `${text}\n\n${response.answer}`,
    claims: [{ text, evidenceKeys: typeof evidenceKeys === "string" ? [evidenceKeys] : evidenceKeys }, ...response.claims],
    sources: [...sources, ...response.sources] };
}
