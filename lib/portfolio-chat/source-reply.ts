import type { PortfolioChunk, PortfolioCorpus } from "../portfolio-knowledge";
import { answerLinkParts } from "./answer-markdown";
import { parsePageContext, startingProjectReply } from "./b2";
import { excerptFromPack, generateAnswer, prepareAnswer } from "./answer-engine";
import { validateAnswer, validateMessages, type ChatMessage } from "./core";
import { defaultPortfolioChatConfig } from "./engine-config";
import { canSuggestSource, relatedFollowUpSections } from "./followups";
import { resolvePublishedLinkReply } from "./link-reply";
import { resolveGuardianReply } from "./guardian";
import { GenerationError } from "./generation";
import type { ResponseLanguage } from "./language";
import { configureModel } from "./provider";
import { verifySelection } from "./selection";
import type { RequestTiming } from "./timing";

type VerifiedQuote = ReturnType<typeof verifySelection>;
type PageContext = ReturnType<typeof parsePageContext>;

function widgetFollowUpQuestion(chunk: PortfolioChunk, language: ResponseLanguage) {
  const section = chunk.sectionTitle;
  if (chunk.language === language && /[?？]$/u.test(section)) return section;
  return {
    en: `What does the “${section}” section cover?`,
    zh: `「${section}」部分介绍了什么？`,
    ja: `「${section}」には何が書かれていますか？`,
  }[language];
}

function previousWidgetFollowUpQuestion(chunk: PortfolioChunk, language: ResponseLanguage) {
  const title = chunk.pageTitle.slice(0, 100).toWellFormed();
  const section = chunk.sectionTitle;
  return {
    en: `What does ${title} say about ${section}?`,
    zh: `「${title}」的「${section}」部分讲了什么？`,
    ja: `「${title}」の「${section}」には何が書かれていますか？`,
  }[language];
}

export function widgetFollowUpReply(corpus: PortfolioCorpus, chunk: PortfolioChunk) {
  const answer = validateAnswer({ language: chunk.language, insufficient: false, answer: "Matching portfolio passage.",
    sourceIds: [chunk.chunkId], recommendedProjectIds: [] }, corpus);
  return { ...answer, answer: chunk.content.slice(chunk.content.indexOf("\n") + 1), insufficient: false };
}

export function widgetResponse(result: { answer: string; sources: ReadonlyArray<{ id?: string; section: string; url: string }>; followUpQuestions?: string[]; excerptFallback?: true }, origin: string,
  context?: { corpus: PortfolioCorpus; language: ResponseLanguage; messages: readonly ChatMessage[]; config?: typeof defaultPortfolioChatConfig; followUpPage?: string }) {
  const answerParts = answerLinkParts(result.answer, origin);
  // Open widgets can keep using their original script after the server restarts.
  const answer = answerParts?.map(part => {
    if (typeof part === "string") return part;
    const destination = part.href.startsWith("mailto:") ? decodeURIComponent(part.href.slice("mailto:".length)) : part.href;
    return destination === part.text ? part.text : `${part.text} (${destination})`;
  }).join("") ?? result.answer;
  let followUps = result.followUpQuestions;
  const followUpSourceIds: string[] = [];
  if (context) {
    followUps = [];
    for (const chunk of relatedFollowUpSections(context.corpus, result.sources, context.messages, context.language, context.config, context.followUpPage)) {
      followUps.push(widgetFollowUpQuestion(chunk, context.language));
      followUpSourceIds.push(chunk.chunkId);
    }
  }
  return {
    answer,
    ...(answerParts && { answerParts }),
    ...(result.excerptFallback && { excerptFallback: true }),
    sources: result.sources.map(source => ({ section: source.section, href: new URL(source.url, origin).href })),
    ...(followUps?.length ? { followUpQuestions: followUps } : {}),
    ...(followUpSourceIds.length ? { followUpSourceIds } : {}),
  };
}

export function validateWidgetQuestion(body: unknown, corpus: PortfolioCorpus) {
  const input = body as { messages?: unknown; pageContext?: unknown; selectionContext?: unknown; followUpSourceId?: unknown } | null;
  const messages = validateMessages(input?.messages);
  // At most five completed turns, with a short preview of each message.
  const history = messages.slice(0, -1);
  if (history.length > 10 || history.some(message => message.content.length > 240)) throw new Error("Invalid conversation history");
  const page = parsePageContext(input?.pageContext, corpus);
  if (input?.followUpSourceId !== undefined) {
    const id = input.followUpSourceId;
    if (typeof id !== "string" || !/^[a-f0-9]{24}$/u.test(id) || input.selectionContext !== undefined) throw new Error("Invalid follow-up");
    const chunk = corpus.chunks.find(candidate => candidate.chunkId === id);
    const languages = ["en", "zh", "ja"] as const;
    const latestQuestion = messages.at(-1)!.content;
    // An open widget may still hold a suggestion from the previous deployment.
    if (!chunk || !canSuggestSource(chunk, corpus) || !languages.some(language =>
      widgetFollowUpQuestion(chunk, language) === latestQuestion || previousWidgetFollowUpQuestion(chunk, language) === latestQuestion)) {
      throw new Error("Invalid follow-up");
    }
    return { messages, page, quote: undefined, followUp: chunk };
  }
  if (input?.selectionContext === undefined) return { messages, page, quote: undefined, followUp: undefined };
  if (!input.selectionContext || typeof input.selectionContext !== "object" || Array.isArray(input.selectionContext)) throw new Error("Invalid selection");
  const { lang, ...selection } = input.selectionContext as Record<string, unknown>;
  const selectionPage = parsePageContext({ pathname: selection.pagePath, lang }, corpus);
  return { messages, page: selectionPage, quote: verifySelection(selection, corpus, selectionPage), followUp: undefined };
}

export class WidgetQuotaError extends Error {
  constructor(readonly status: 429 | 503) { super("Widget quota reservation failed"); }
}

const generationFallbackReasons = {
  cancelled: null, timeout: "model_timeout", provider: "model_provider",
  json: "model_format", schema: "model_format", empty: "model_format",
} as const;

function directWidgetReply(corpus: PortfolioCorpus, messages: ChatMessage[], language: ResponseLanguage,
  quote: VerifiedQuote | undefined, page: PageContext | undefined, config: typeof defaultPortfolioChatConfig) {
  const question = messages.at(-1)!.content;
  const guardian = resolveGuardianReply(question, language);
  if (guardian) return { answer: guardian.answer, sources: [], recommendations: [], insufficient: guardian.insufficient ?? true };
  if (quote) return null;
  return resolvePublishedLinkReply(corpus, question, language, { config, page, messages }) ?? startingProjectReply(corpus, question, language);
}

export function createModelReply(corpus: PortfolioCorpus, env: Record<string, string | undefined> = process.env, config = defaultPortfolioChatConfig) {
  const provider = configureModel(env, undefined, { allowCustom: true });
  if (!provider) throw new Error("Configure a supported model provider before enabling model replies");
  const objectMode = provider.provider === "qwen" && provider.jsonMode === "object";

  const reply = async (messages: ChatMessage[], language: ResponseLanguage, quote?: VerifiedQuote,
    options: {
      page?: PageContext; signal?: AbortSignal; enterModel?: () => (() => void) | null;
      reserve?: () => Promise<boolean>; fallbackToExcerpt?: boolean; timing?: RequestTiming;
    } = {}) => {
    const direct = directWidgetReply(corpus, messages, language, quote, options.page, config);
    if (direct) {
      options.timing?.answer("direct");
      return direct;
    }
    const input = { corpus, messages, language, config, page: options.page, selection: quote, allowUnstructuredCatalog: true, historyForResolutionOnly: true, timing: options.timing };
    const { pack, answer } = await prepareAnswer(input);
    if (answer) {
      options.timing?.answer("direct");
      return answer;
    }
    options.signal?.throwIfAborted();
    const releaseModel = options.enterModel?.();
    try {
      if (releaseModel === null) throw new WidgetQuotaError(429);
      if (options.reserve) {
        let allowed: boolean;
        try { allowed = await options.reserve(); } catch { throw new WidgetQuotaError(503); }
        if (allowed !== true) throw new WidgetQuotaError(429);
      }
      const { answer } = await generateAnswer(input, pack, provider, objectMode, options.signal);
      options.timing?.answer("model");
      return answer;
    } catch (error) {
      const reason = error instanceof WidgetQuotaError ? (error.status === 429 ? "quota_denied" : "quota_unavailable") :
        error instanceof GenerationError ? generationFallbackReasons[error.kind] : null;
      if (!reason || (reason !== "model_format" && !options.fallbackToExcerpt)) throw error;
      options.signal?.throwIfAborted();
      const excerpt = excerptFromPack(input, pack);
      options.timing?.answer("excerpt", reason);
      return excerpt.sources.length ? { ...excerpt, excerptFallback: true as const } : excerpt;
    } finally {
      releaseModel?.();
    }
  };
  const modelDetails = provider.provider === "custom" ? { provider: provider.provider } : { provider: provider.provider, name: provider.modelId };
  return Object.assign(reply, { modelDetails });
}

export async function excerptReply(corpus: PortfolioCorpus, messages: ChatMessage[], language: ResponseLanguage,
  quote?: VerifiedQuote, page?: PageContext, timing?: RequestTiming, config = defaultPortfolioChatConfig) {
  const direct = directWidgetReply(corpus, messages, language, quote, page, config);
  if (direct) {
    timing?.answer("direct");
    return direct;
  }
  const input = { corpus, messages, language, config, page, selection: quote, timing, allowUnstructuredCatalog: true };
  const { pack, answer } = await prepareAnswer(input);
  timing?.answer("excerpt");
  return answer ?? excerptFromPack(input, pack);
}
