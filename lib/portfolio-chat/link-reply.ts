import { legacyContactLinks } from "../knowledge/published-links";
import type { PortfolioCorpus } from "../portfolio-knowledge";
import type { CanonicalAnswer } from "./answer-engine";
import type { ChatMessage } from "./core";
import { defaultPortfolioChatConfig, isInternalSource, replaceOwnerMentions, sourcePath, type PortfolioChatConfig } from "./engine-config";
import type { ResponseLanguage } from "./language";
import { removePageLabel, removeProjectLabels, resolveContext } from "./retrieval";

const questionWords = new Set((
  "a about access account address an are can could do does download find for get give have her here his how i is it its know link links " +
  "may me of on open page please portfolioowner profile public read see send share show site tell that the their this to url urls visit want web website what where which would you your"
).split(" "));
const ownerReference = /\b(?:his|her|their|your|portfolioowner)\b|(?:他|她|你|站长|站長|作者)的|(?:作者|彼|彼女)の/iu;
const contactRequest = /^(?:(?:what(?: is| are|'s)?|where(?: can i find)?|(?:could|can|may) (?:you|i) (?:have|know|get|see|find|share|give me)|(?:share|show(?: me)?|give me|send me|find))\s+)?(?:(?:the|his|her|their|your|portfolioowner(?:'s)?)\s+)?(?:public\s+)?(?:e-?mail(?: address)?|(?:linkedin|github|gitlab)(?: (?:profile|page|account))?)$/iu;
const contactAction = /^how (?:can|could|do|may) (?:i|we) (?:contact|reach|get in touch with) (?:you|him|her|them|portfolioowner|(?:the )?(?:author|owner|portfolio owner))$|^(?:怎么|怎麼|如何)联系(?:作者|站长|他|她|你)$|^(?:作者|本人)にどう連絡(?:できますか|しますか)$/iu;
const localizedContactRequest = /^(?:(?:请问|請問|可以(?:给我|給我|告诉我|告訴我)|(?:告诉|告訴|发给|給)我)\s*)?(?:(?:他|她|你|站长|站長|作者|portfolioowner)的\s*)?(?:邮箱|郵箱|电邮|電郵|电子邮件|電子郵件|e-?mail|linkedin)(?:的?(?:地址|账号|帳號|链接|連結))?\s*(?:是什么|是什麼|在哪[里裡]?|吗|嗎)?$|^(?:(?:作者|本人|彼|彼女|portfolioowner)の\s*)?(?:メール(?:アドレス)?|linkedin(?:の(?:プロフィール|リンク))?)(?:を教えて(?:ください)?|は何ですか)?$/iu;
const navigationRequest = /^(?:(?:please\s+)?(?:open|visit|download|take me to)\s+|where\s+(?:can|could|do|should)\s+(?:i|we)\s+(?:find|see|read|access|open|visit|download)\s+)/iu;
const locatorRequest = /^(?:(?:(?:what(?: is| are|'s)?|(?:can|could|would) you (?:send|share|give|show)(?: me)?|(?:send|share|give|show)(?: me)?|please share)\s+)?(?:the\s+)?(?:link|url|website|web address)\s+(?:for|to|of)\s+\S[^?]{0,160}|(?:(?:what(?: is| are|'s)?|(?:can|could|would) you (?:send|share|give|show)(?: me)?|(?:send|share|give|show)(?: me)?)\s+)?(?:the\s+)?[^?]{0,160}\b(?:link|url|website|web address))$/iu;
const localizedLocatorRequest = /(?:链接|連結|网址|網址)\s*(?:是什么|是什麼|在哪[里裡]?|吗|嗎)?$|(?:のリンク|のウェブサイト|のURL)\s*(?:を教えて(?:ください)?|は何ですか)?$/iu;
const words = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\be-mail\b/gu, "email")
  .match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+|[\p{Script=Latin}\p{N}]+|[\p{L}\p{N}]+/gu) ?? [];
const emailWords = words("email 邮箱 郵箱 电邮 電郵 电子邮件 電子郵件 メール メールアドレス");

function linkSubject(question: string) {
  const subject = question.replace(/[?!.？。！]+$/u, "")
    .replace(/['’]s\b/giu, "")
    .replace(/^(?:take me to|where\s+(?:can|could|do|should)\s+(?:i|we))\s+/iu, "")
    .replace(/^(?:请问|請問|可以(?:给我|給我|告诉我|告訴我)|(?:告诉|告訴|发给|給)我)\s*/u, "")
    .replace(/^(?:(?:他|她|你|站长|站長|作者|portfolioowner)的|(?:作者|本人|彼|彼女|portfolioowner)の)\s*/iu, "")
    .replace(/\s*(?:的?(?:链接|連結|网址|網址|地址|账号|帳號)|の(?:リンク|プロフィール|ウェブサイト|URL))?\s*(?:是什么|是什麼|在哪[里裡]?|吗|嗎|を教えて(?:ください)?|は何ですか)?\s*$/iu, "");
  return [...new Set(words(subject).filter(word => !questionWords.has(word)))];
}

export function resolvePublishedLinkReply(corpus: PortfolioCorpus, question: string, language: ResponseLanguage, options: {
  config?: PortfolioChatConfig;
  page?: { path: string; projectId: string | null } | null;
  messages?: ChatMessage[];
} = {}): CanonicalAnswer | null {
  const { config = defaultPortfolioChatConfig, page, messages } = options;
  const query = replaceOwnerMentions(question.normalize("NFKC"), config).trim();
  const request = query.replace(/[?!.？。！]+$/u, "").replace(/[’]/gu, "'").trimEnd();
  const emailContact = contactAction.test(request);
  const contact = emailContact || contactRequest.test(request) || localizedContactRequest.test(request);
  if (!contact && !navigationRequest.test(request) && !locatorRequest.test(request) && !localizedLocatorRequest.test(request)) return null;
  const subject = emailContact ? ["email"] : linkSubject(query);
  if (!subject.length || subject.length > 8) return null;

  const owner = emailContact || ownerReference.test(query);
  const context = owner ? undefined : resolveContext(messages ?? [{ role: "user", content: question }], corpus, config);
  if (context?.ambiguousEntity || context?.multiplePriorProjects) return null;
  const project = context?.projects.length === 1 ? context.projects[0] : page?.projectId;
  const scopedSubject = context?.sourcePage ? linkSubject(removePageLabel(query, context.sourcePage.title)) :
    project ? linkSubject(removeProjectLabels(query, [project], corpus, config)) : [];
  const preferredPath = owner || !page?.projectId ? config.profilePath ?? config.homePath ?? "/" : page.path;
  const matches = corpus.pages.flatMap(source => {
    if (!isInternalSource(source.url) || owner && source.kind !== "page") return [];
    const pinnedPage = context?.sourcePage?.url;
    if (pinnedPage && source.url !== pinnedPage) return [];
    const sameProject = Boolean(pinnedPage || project && !owner && source.projectId === project);
    if (context?.projects.length === 1 && !sameProject &&
        (source.kind !== "page" || !context.explicit.length)) return [];
    const links = source.publicLinks ?? legacyContactLinks(source.publicContacts, source.language);
    return links.flatMap(link => {
      const email = link.href.startsWith("mailto:");
      const url = new URL(link.href, "https://portfolio.invalid");
      const internal = link.href.startsWith("/");
      if (emailContact && !email) return [];
      if (contact && internal) return [];
      const labels = words(link.label).filter(word => !questionWords.has(word));
      const addressWords = email ? emailWords : internal ? [] : words(url.hostname.replace(/^www\./u, ""));
      const keywords = new Set([...labels, ...addressWords]);
      const matchesSubject = subject.every(word => keywords.has(word)) ||
        sameProject && scopedSubject.length > 0 && scopedSubject.every(word => keywords.has(word));
      if (!matchesSubject) return [];
      return [{ source, link, email, preferred: Number(sameProject) * 2 + Number(sourcePath(source.url) === preferredPath),
        localized: Number(source.language === language), exact: Number(labels.join(" ") === subject.join(" ")) }];
    });
  });
  matches.sort((a, b) => b.preferred - a.preferred || b.localized - a.localized || b.exact - a.exact);
  const match = matches[0];
  if (!match || matches.some(item => item.link.href !== match.link.href && item.preferred === match.preferred &&
      item.localized === match.localized && item.exact === match.exact)) return null;

  const { link, email, source } = match;
  const text = email ? decodeURIComponent(link.href.slice("mailto:".length)) : link.label;
  const answer = `[${text.replace(/[\\\[\]<>]/gu, "\\$&")}](<${link.href}>)`;
  return { language, answer, insufficient: false, claims: [], recommendations: [], followUpQuestions: [],
    sources: [{ id: "link:" + source.url, title: source.title, section: source.title, url: source.url, projectId: source.projectId }],
  };
}
