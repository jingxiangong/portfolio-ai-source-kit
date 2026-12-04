import { z } from "zod";
import type { PortfolioCorpus } from "../portfolio-knowledge";
import { isExcludedLink } from "../knowledge/link-url";
import { sourcePath, type PortfolioChatConfig } from "../portfolio-chat/engine-config";
import { keywordTerms } from "../portfolio-chat/keyword-search";
import { matchProjectNames } from "../portfolio-chat/retrieval";
import type { ResponseLanguage } from "../portfolio-chat/language";

const description = z.string().trim().min(1).max(260);
const localized = z.strictObject({ en: description, zh: description.optional(), ja: description.optional() });
const settingsSchema = z.strictObject({
  projects: z.array(z.strictObject({
    id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u).max(80),
    cover: z.string().regex(/^\/images\/[a-zA-Z0-9_./-]+\.(?:png|jpe?g|webp|avif)$/iu).max(240),
    alt: localized,
    summary: localized,
    reason: localized,
    interests: z.array(z.string().trim().min(2).max(65)).max(40),
  })).max(50),
});

export function parseHostedRecommendations(input: unknown, corpus: PortfolioCorpus) {
  const settings = settingsSchema.parse(input ?? { projects: [] });
  const ids = new Set<string>();
  const excluded = corpus.report.exclusions.map(item => item.pathname);
  for (const project of settings.projects) {
    if (ids.has(project.id) || !corpus.caseStudies.some(page => page.projectId === project.id) ||
        sourcePath(project.cover) !== project.cover || isExcludedLink(project.cover, excluded)) {
      throw new Error("Hosted recommendations require unique published project IDs and public cover paths");
    }
    ids.add(project.id);
  }
  return settings;
}

const projectWord = /\b(?:projects?|case studies|case study)\b|项目|專案|作品|プロジェクト|事例/iu;
const articleWord = /\b(?:blogs?|blog posts?|articles?|writings?|posts?|notes?)\b|博客|博文|文章|笔记|筆記|ブログ|記事/iu;
const discoveryQuestion = /\b(?:recommend(?:ation|ations|ed)?|which (?:projects?|case stud(?:y|ies)|blogs?|articles?|posts?) (?:should|could|can)|(?:what|where) should i (?:see|look at|explore|start)|featured (?:here|projects?)|(?:projects?|articles?|posts?) (?:are|is) featured|what (?:is|['’]s) worth (?:reading|exploring))\b|推荐|推薦|(?:先|值得|适合|適合)看|从哪(?:个|里)开始|おすすめ|お勧め|まず.{0,25}(?:見る|読む|見れば|読めば)/iu;
const articleAndProject = /\b(?:projects?\s+and\s+(?:blogs?|articles?|posts?)|(?:blogs?|articles?|posts?)\s+and\s+projects?)\b|项目[和与及、](?:博客|文章)|(?:ブログ|記事)と(?:プロジェクト|作品)|(?:プロジェクト|作品)と(?:ブログ|記事)/iu;
const asksSeveralProjects = /\bprojects\b|(?:几个|幾個|一些|哪些|多个|多個)(?:公开)?(?:项目|專案)|複数|いくつか/iu;

export type HostedDiscoveryGroup = {
  kind: "projects" | "articles";
  title: string;
  items: { title: string; url: string; cover?: string; alt?: string; summary?: string; reason?: string }[];
};

export function hostedDiscoveryReply(corpus: PortfolioCorpus, question: string, language: ResponseLanguage,
  settings: ReturnType<typeof parseHostedRecommendations>, config: PortfolioChatConfig) {
  const query = question.normalize("NFKC").trim();
  if (!discoveryQuestion.test(query)) return null;
  const asksArticles = articleWord.test(query);
  const asksProjects = projectWord.test(query);
  if (!asksArticles && !asksProjects && !/portfolio|作品集|ポートフォリオ|值得看|先看什么|where should i start/iu.test(query)) return null;
  const both = articleAndProject.test(query) || (!asksArticles && !asksProjects);
  const explicit = matchProjectNames(query, corpus, config).ids;
  const local = (text: z.infer<typeof localized>) => text[language] ?? text.en;
  const normalized = query.toLocaleLowerCase("en");
  const labels = {
    en: { start: (name: string) => `Start with ${name}.`, articlesIntro: "Here’s what I’d suggest reading.", projects: "Projects", articles: "Articles", empty: "I couldn’t find a matching public recommendation." },
    zh: { start: (name: string) => `可以先看「${name}」。`, articlesIntro: "可以先读这几篇。", projects: "项目", articles: "文章", empty: "没有找到符合这个方向的公开推荐。" },
    ja: { start: (name: string) => `まず「${name}」からご覧ください。`, articlesIntro: "こちらの記事からどうぞ。", projects: "プロジェクト", articles: "記事", empty: "条件に合う公開コンテンツが見つかりませんでした。" },
  }[language];
  const groups: HostedDiscoveryGroup[] = [];

  if (!asksArticles || both) {
    const byId = new Map(corpus.caseStudies.filter(page => page.language === "en").map(page => [page.projectId, page]));
    for (const page of corpus.caseStudies) if (page.language === language || !byId.has(page.projectId)) byId.set(page.projectId, page);
    const ranked = [...byId].map(([id, page], index) => {
      const position = settings.projects.findIndex(project => project.id === id);
      const display = settings.projects[position];
      const score = display?.interests.filter(topic => normalized.includes(topic.normalize("NFKC").toLocaleLowerCase("en"))).length ?? 0;
      return { page, display, score, position: position < 0 ? settings.projects.length + index : position };
    }).filter(item => !explicit.length || explicit.includes(item.page.projectId))
      .sort((a, b) => b.score - a.score || a.position - b.position);
    const preferred = ranked[0]?.score ? ranked.filter(item => item.score) : ranked;
    const items = preferred.slice(0, both || asksSeveralProjects.test(query) ? 2 : 1).map(({ page, display }) => ({
      title: page.title, url: page.url, ...(display && {
        cover: display.cover, alt: local(display.alt), summary: local(display.summary), reason: local(display.reason),
      }),
    }));
    if (items.length) groups.push({ kind: "projects", title: labels.projects, items });
  }

  if (asksArticles || both) {
    const terms = [...new Set(keywordTerms(query, language))];
    const pages = corpus.pages.filter(page => page.kind === "blog" && (page.language === language || page.language === "en") &&
      (!explicit.length || (page.projectId && explicit.includes(page.projectId))));
    const articles = pages.map(page => {
      const title = new Set(keywordTerms(page.title, page.language));
      const body = new Set(corpus.chunks.filter(chunk => chunk.sourceUrl.split("#")[0] === page.url)
        .flatMap(chunk => keywordTerms(chunk.content, chunk.language)));
      const score = terms.reduce((sum, term) => sum + (title.has(term) ? 3 : body.has(term) ? 1 : 0), 0);
      return { page, score };
    }).sort((a, b) => Number(b.page.language === language) - Number(a.page.language === language) || b.score - a.score);
    const seen = new Set<string>();
    const items = articles.filter(({ page }) => {
      const path = sourcePath(page.url);
      if (seen.has(path)) return false;
      seen.add(path);
      return true;
    }).slice(0, 2).map(({ page }) => ({ title: page.title, url: page.url }));
    if (items.length) groups.push({ kind: "articles", title: labels.articles, items });
  }
  const first = groups[0];
  const primary = corpus.chunks.find(passage => passage.sourceUrl.split("#")[0] === first?.items[0].url);
  const sources = primary ? [{ id: primary.chunkId, url: primary.sourceUrl, section: primary.sectionTitle }] : [];
  const answer = !first ? labels.empty : first.kind === "projects" ? labels.start(first.items[0].title) : labels.articlesIntro;
  return { answer, sources, recommendationGroups: groups };
}
