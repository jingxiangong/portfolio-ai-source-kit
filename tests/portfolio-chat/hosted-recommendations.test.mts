import assert from "node:assert/strict";
import test from "node:test";
import { hostedDiscoveryReply, parseHostedRecommendations } from "../../lib/hosted/recommendations";
import { buildKnowledgeCorpus, type KnowledgeSource } from "../../lib/knowledge/contract";
import { defaultPortfolioChatConfig } from "../../lib/portfolio-chat/engine-config";
import { widgetResponse } from "../../lib/portfolio-chat/source-reply";

const sources: KnowledgeSource[] = [
  { access: "public", format: "rendered", page: { url: "/work/archive", title: "Archive", language: "en", kind: "case-study", projectId: "archive" },
    sections: [{ title: "About", text: "The Archive is a public library repository for local research." }] },
  { access: "public", format: "rendered", page: { url: "/work/trail", title: "Trail", language: "en", kind: "case-study", projectId: "trail" },
    sections: [{ title: "Overview", text: "A guide to outdoor activities and trail routes." }, { title: "Testing", anchor: "testing", text: "We tested navigation with five walkers on a public trail." }] },
  { access: "public", format: "rendered", page: { url: "/work/trail?lang=zh", title: "Trail", language: "zh", kind: "case-study", projectId: "trail" },
    sections: [{ title: "概述", text: "户外活动和步道的导航指南。" }, { title: "步道验证", anchor: "testing", text: "我们邀请了五位徒步者在公开步道上测试路线导航。" }] },
  { access: "public", format: "rendered", page: { url: "/notes/dewey", title: "How libraries classify books", language: "en", kind: "blog", projectId: "archive" },
    sections: [{ title: "Cataloguing", text: "Public notes about the Dewey system and library classification." }] },
  { access: "public", format: "rendered", page: { url: "/notes/markers", title: "Reading trail markers", language: "en", kind: "blog", projectId: "trail" },
    sections: [{ title: "Markings", text: "Trail users rely on distinct markings to stay on the right route." }] },
  { access: "protected", url: "/work/private" },
  { access: "protected", url: "/images/private" },
];
const corpus = await buildKnowledgeCorpus(sources, "recommendation-fixture", async () => {});
const card = {
  id: "trail", cover: "/images/trail.webp", alt: { en: "Trail map", zh: "步道地图" },
  summary: { en: "An outdoor activity guide.", zh: "户外活动指南。" },
  reason: { en: "See how route discovery works.", zh: "了解如何寻找步道路线。" },
  interests: ["outdoor activities", "trail navigation", "步道"],
};
const settings = parseHostedRecommendations({ projects: [
  card, { ...card, id: "archive", cover: "/images/archive.jpg", interests: ["library research", "图书馆"] },
] }, corpus);
const discover = (question: string, language: "en" | "zh" | "ja" = "en") =>
  hostedDiscoveryReply(corpus, question, language, settings, defaultPortfolioChatConfig);

test("generic discovery honors site order, keeps context, and recommends the localized project card", () => {
  const en = discover("Which project should I explore?");
  assert.equal(en?.answer, "Start with Trail.");
  assert.equal(en?.recommendationGroups[0].items[0].cover, "/images/trail.webp");
  assert.equal(en?.recommendationGroups.length, 1);
  const zh = discover("推荐先看哪个项目？", "zh");
  assert.equal(zh?.recommendationGroups[0].items[0].url, "/work/trail?lang=zh");
  assert.equal(zh?.recommendationGroups[0].items.length, 1);
  assert.equal(zh?.recommendationGroups[0].items[0].summary, card.summary.zh);
  const payload = widgetResponse(en!, "https://portfolio.example", {
    corpus, language: "en", messages: [{ role: "user", content: "Which project should I explore?" }],
    followUpPage: en?.recommendationGroups[0].items[0].url,
  });
  assert.ok(payload.followUpQuestions?.some(question => /Testing/u.test(question)));
  assert.equal(payload.followUpSourceIds?.length, payload.followUpQuestions?.length);
  assert.ok(payload.followUpSourceIds?.every(id =>
    corpus.chunks.find(chunk => chunk.chunkId === id)?.sourceUrl.startsWith("/work/trail")));
});

test("explicit interests change the leading project, and articles retain separate destinations", () => {
  assert.equal(discover("Recommend a project about library research.")?.recommendationGroups[0].items[0].title, "Archive");
  const blog = discover("Recommend a blog about Trail.");
  assert.deepEqual(blog?.recommendationGroups.map(group => group.kind), ["articles"]);
  assert.equal(blog?.recommendationGroups[0].items[0].url, "/notes/markers");
  const both = discover("Recommend projects and articles to explore.");
  assert.deepEqual(both?.recommendationGroups.map(group => group.kind), ["projects", "articles"]);
  assert.ok(both?.recommendationGroups[0].items.every(item => item.url.startsWith("/work/")));
  assert.ok(both?.recommendationGroups[1].items.every(item => item.url.startsWith("/notes/")));
  assert.deepEqual(both?.sources.map(source => source.url), ["/work/trail"]);
  assert.equal(discover("What did you test on Trail?"), null);
});

test("recommendation media and IDs cannot point to excluded or unapproved material", () => {
  for (const invalid of [
    { ...card, id: "private" },
    { ...card, cover: "/images/private/cover.webp" },
    { ...card, cover: "/images/../private.png" },
    { ...card, cover: "https://other.example/images/trail.png" },
  ]) assert.throws(() => parseHostedRecommendations({ projects: [invalid] }, corpus));
  assert.throws(() => parseHostedRecommendations({ projects: [card, card] }, corpus));
});
