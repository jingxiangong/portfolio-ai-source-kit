import { portfolioLanguageTerms, replaceOwnerMentions } from "./engine-config";
import { defaultPortfolioChatConfig } from "./engine-config";
import { isSubstantivePassage, removeProjectLabels, resolveProjects } from "./retrieval";
import { keywordTerms } from "./keyword-search";
import type { B2Intent, ChatMessage } from "./core";
import type { PortfolioChunk, PortfolioCorpus } from "../portfolio-knowledge";
import { clearlyWrongLanguage, type ResponseLanguage } from "./language";

// These patterns reject invitations addressed to the visitor, rather than
// attempting to rewrite questions or identify every possible form of speech.
const assistantInvitation = /(?:\b(?:would|do|did|are|were|will|can)\s+you\s+(?:like|want|interested|prefer|care|curious)\b|\bare\s+you\s+interested\b|\b(?:shall|should|may|can)\s+i\s+(?:explain|show|tell|describe|share|help|elaborate|provide)\b|(?:你|您)(?:是否|会不会|有没有|有沒有|想不想|愿不愿意|願不願意|想要|想|要|愿意|願意|有兴趣|有興趣)[^？?]{0,60}(?:了解|知道|看看|看|听|聽|探索|学习|學習|介绍|介紹|我|吗|嗎|么|麼)|(?:需要|要不要|想不想)(?:我|再|进一步|進一步)|(?:ご興味|興味)(?:が|は)?(?:あります|ございます|ある)|(?:知りたい|見たい|聞きたい|ご覧になりたい|知りたく|見たく)(?:ですか|でしょうか|ありませんか|思いますか)|(?:説明|紹介|お見せ|お伝え)(?:しましょうか|しますか|いたしましょうか))/iu;

const personalFollowUpTopic = /(?:\b(?:portfolioowner|he|his|designer|design(?:er)?|industrial design|background|education|study|approach|perspective|judgment|work with engineers|product design|projects?)\b|工业设计|設計|设计|設計|背景|教育|学习|學習|项目|作品|设计理念|設計理念|エンジニア|デザイン|プロダクト|学歴|考え方|アプローチ|作品)/iu;
const unrelatedProjectDetail = /(?:\b(?:research findings|research methods|interviews?|participants|figma workflow|timeline|team structure|implementation history|beta users?|metrics)\b|研究结果|研究方法|参与者|參與者|访谈|インタビュー|参加者|チーム構成|実装履歴|実装経緯|メトリクス|指標)/iu;

export function canSuggestSource(chunk: PortfolioChunk, corpus: PortfolioCorpus) {
  return chunk.accessLevel === "public" && chunk.buildVersion === corpus.contentHash &&
    corpus.pages.some(page => page.url === chunk.sourceUrl.split("#")[0]) &&
    isSubstantivePassage(chunk) && chunk.sectionTitle.length >= 3 && chunk.sectionTitle.length <= 100 &&
    !/[<>\r\n]|https?:\/\//iu.test(chunk.sectionTitle);
}

const genericHeading = /^(?:overview|summary|introduction|conclusion|references|credits|links?|contact|navigation|appendix|概述|简介|概要|付録)$/iu;
const broadHeading = /^(?:overview|summary|introduction|about(?: the project)?|project (?:overview|summary|at a glance)|概述|简介|概要|紹介)$/iu;
const lowSignal = new Set(["also", "based", "cover", "includes", "including", "make", "one", "part", "project", "section", "take", "team", "work"]);
const plainText = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const bodyOf = (chunk: PortfolioChunk) => chunk.content.slice(chunk.content.indexOf("\n") + 1);

export function relatedFollowUpSections(corpus: PortfolioCorpus, sources: ReadonlyArray<{ id?: string; url: string; section: string }>,
  messages: readonly ChatMessage[], language: ResponseLanguage, config = defaultPortfolioChatConfig, sourcePage?: string) {
  if (!sources.length || sources.some(source => source.id?.startsWith("link:"))) return [];
  const cited = corpus.chunks.filter(chunk => sources.some(source => source.url === chunk.sourceUrl && source.section === chunk.sectionTitle) &&
    chunk.buildVersion === corpus.contentHash && chunk.accessLevel === "public");
  const projects = [...new Set(cited.map(chunk => chunk.projectId))];
  const pages = new Set(cited.map(chunk => chunk.sourceUrl.split("#")[0]));
  if (projects.length !== 1 || (projects[0] === null && pages.size !== 1)) return [];
  const project = projects[0];
  const terms = (text: string) => new Set(keywordTerms(project ? removeProjectLabels(text, [project], corpus, config) : text, language)
    .filter(word => !lowSignal.has(word) && (word.length >= 3 || /\p{Script=Han}|\p{Script=Katakana}/u.test(word))));
  const covered = new Set(cited.map(chunk => plainText(chunk.sectionTitle)));
  const asked = messages.filter(message => message.role === "user").map(message => terms(message.content));
  const answered = messages.filter(message => message.role === "assistant").map(message => plainText(message.content));
  const question = asked.at(-1) ?? new Set<string>();
  const evidence = terms(cited.map(chunk => chunk.content).join(" "));
  const broad = cited.some(chunk => broadHeading.test(chunk.sectionTitle) || chunk.sectionTitle === chunk.pageTitle);

  const ordered = corpus.chunks.flatMap(chunk => {
    const page = chunk.sourceUrl.split("#")[0];
    if (chunk.language !== language || chunk.projectId !== project || (sourcePage && page !== sourcePage) || (!project && !pages.has(page)) ||
        !canSuggestSource(chunk, corpus) || genericHeading.test(chunk.sectionTitle)) return [];
    const label = plainText(chunk.sectionTitle);
    const heading = [...terms(chunk.sectionTitle)];
    if (!heading.length || covered.has(label) || asked.some(askedTerms => heading.every(word => askedTerms.has(word)))) return [];
    const body = bodyOf(chunk);
    const opening = plainText(body).slice(0, 42);
    if (opening.length >= 24 && answered.some(answer => answer.includes(opening))) return [];
    const bodyTerms = [...terms(body)];
    const topical = heading.filter(word => question.has(word) || evidence.has(word)).length;
    const shared = bodyTerms.filter(word => question.has(word) || evidence.has(word)).length;
    // An introduction opens the project as a whole. For more specific answers
    // require an actual topic shared by both passages.
    if (!topical && !shared && !(broad && project)) return [];
    return [{ chunk, label, score: 3 * topical + Math.min(4, shared) }];
  }).sort((a, b) => b.score - a.score);
  return ordered.filter(({ label }) => {
    if (covered.has(label)) return false;
    covered.add(label);
    return true;
  }).slice(0, 2).map(({ chunk }) => chunk);
}

export function validateFollowUpQuestions(questions: string[], messages: ChatMessage[], previous: string[], corpus: PortfolioCorpus, favorFeatured = false, language?: ResponseLanguage, intent?: B2Intent, config = defaultPortfolioChatConfig): string[] {
  const normalize = (q: string) => q.toLocaleLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
  const seen = new Set([...messages.filter(m => m.role === "user").map(m => m.content), ...previous].map(normalize));
  const languageTerms = portfolioLanguageTerms(config);
  const valid = questions.flatMap(item => {
    const q = item.trim(), key = normalize(q);
    if (!key || seen.has(key) || assistantInvitation.test(q) || (language && clearlyWrongLanguage(q, language, languageTerms)) || /(?:https?:\/\/|www\.|[<>])/iu.test(q) || !/[?？]$/u.test(q) ||
        (intent === "PERSONAL_OVERVIEW" && (!personalFollowUpTopic.test(replaceOwnerMentions(q, config)) || unrelatedProjectDetail.test(q)))) return [];
    const projects = resolveProjects([{ role: "user", content: q }], corpus, config);
    if (projects.some(id => !corpus.caseStudies.some(project => project.projectId === id))) return [];
    seen.add(key); return [q];
  });
  const featured = config.preferredFollowUpProject;
  if (favorFeatured && featured) valid.sort((a, b) => Number(resolveProjects([{role:"user",content:b}], corpus, config).includes(featured)) - Number(resolveProjects([{role:"user",content:a}], corpus, config).includes(featured)));
  return valid.slice(0, 3);
}

/** Reuse public discovery questions if the model has no eligible suggestions. */
export function fallbackFollowUpQuestions(corpus: PortfolioCorpus, messages: ChatMessage[], projects: string[], language: ResponseLanguage, config = defaultPortfolioChatConfig): string[] {
  const normalize = (text: string) => text.toLocaleLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
  const current = normalize(messages.at(-1)?.content ?? "");
  const project = projects.length === 1 ? corpus.caseStudies.find(item => item.projectId === projects[0] && item.language === language) : undefined;
  const name = project?.title.trim();
  const safeName = name && name.length <= 80 && !/(?:https?:\/\/|www\.|[<>])/iu.test(name) ? name : undefined;
  const hasPage = (pathname: string | undefined) => corpus.pages.some(page => page.language === language && new URL(page.url, "http://localhost").pathname === pathname);
  const projectQuestion = safeName ? { en: `What is ${safeName}?`, zh: `${safeName} 是什么项目？`, ja: `${safeName}はどんなプロジェクトですか？` }[language] : undefined;
  const catalogQuestion = hasPage(config.projectDirectoryPath) ? { en: "What projects has {owner} worked on?", zh: "{owner} 做过哪些项目？", ja: "{owner}はどのようなプロジェクトに取り組みましたか？" }[language].replace("{owner}", () => config.ownerName) : undefined;
  const profileQuestion = hasPage(config.profilePath) ? { en: "How does {owner} approach product design?", zh: "{owner} 如何进行产品设计？", ja: "{owner}はプロダクトデザインにどう取り組んでいますか？" }[language].replace("{owner}", () => config.ownerName) : undefined;
  // Previously shown suggestions may be reused when the model supplies no new
  // ones; do not repeat the question that the visitor just asked.
  return [projectQuestion, catalogQuestion, profileQuestion].filter((question): question is string => Boolean(question && normalize(question) !== current)).slice(0, 2);
}
