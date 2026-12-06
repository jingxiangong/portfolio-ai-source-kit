import assert from "node:assert/strict";
import test from "node:test";
import { buildKnowledgeCorpus, type KnowledgeSource } from "../../lib/knowledge/contract";
import { prepareAnswer } from "../../lib/portfolio-chat/answer-engine";
import { parsePageContext } from "../../lib/portfolio-chat/b2";
import type { ChatMessage } from "../../lib/portfolio-chat/core";
import { defaultPortfolioChatConfig } from "../../lib/portfolio-chat/engine-config";
import { resolveContext } from "../../lib/portfolio-chat/retrieval";
import { createModelReply, excerptReply, validateWidgetQuestion } from "../../lib/portfolio-chat/source-reply";

const lanternTesting = "The Lantern team tested the prototype with six visitors.";
const spruceTesting = "The Spruce team tested the prototype with four gardeners.";
const project = (id: string, title: string, testing: string): KnowledgeSource => ({
  access: "public", format: "rendered",
  page: { url: `/work/${id}`, title, projectId: id, language: "en", kind: "case-study" },
  sections: [{ title: "Testing", anchor: "testing", text: testing }],
});
const corpus = await buildKnowledgeCorpus([
  project("lantern", "Lantern", lanternTesting),
  project("spruce", "Spruce", spruceTesting),
], "hosted-conversation", async () => {});
const config = { ...defaultPortfolioChatConfig, retrievalMode: "keyword" as const };

const user = (content: string): ChatMessage => ({ role: "user", content });
const assistant = (content: string): ChatMessage => ({ role: "assistant", content });
const excerpt = (messages: ChatMessage[]) => excerptReply(corpus, messages, "en", undefined, undefined, undefined, config);

test("the Hosted request accepts five short, ordered pairs and a full latest question", () => {
  const latest = user("问".repeat(2000));
  const pairs = Array.from({ length: 5 }, () => [user("问".repeat(240)), assistant("🌱".repeat(120))]).flat();
  const accepted = [...pairs, latest];
  assert.deepEqual(validateWidgetQuestion({ messages: accepted }, corpus).messages, accepted);
  assert.throws(() => validateWidgetQuestion({ messages: [...pairs, user("Extra question"), assistant("Extra answer"), latest] }, corpus));
  assert.throws(() => validateWidgetQuestion({ messages: [user("问".repeat(241)), assistant("Reply"), latest] }, corpus));
  assert.throws(() => validateWidgetQuestion({ messages: [user("Earlier question"), assistant("🌱".repeat(121)), latest] }, corpus));
  assert.throws(() => validateWidgetQuestion({ messages: [assistant("Wrong role"), latest] }, corpus));
  assert.throws(() => validateWidgetQuestion({ messages: [...pairs, user("问".repeat(2001))] }, corpus));
});

test("Hosted follow-ups use recent project context and cite the current public corpus", async () => {
  const history = [user("Tell me about Lantern."), assistant("Lantern is a portfolio project.")];
  const latest = user("How was it tested?");
  const standalone = await excerpt([latest]);
  assert.equal(standalone.clarification, true);
  const { messages } = validateWidgetQuestion({ messages: [...history, latest] }, corpus);
  const followUp = await excerpt(messages);
  assert.equal(followUp.answer, lanternTesting);
  assert.deepEqual(followUp.sources.map(source => source.url), ["/work/lantern#testing"]);

  for (const question of ["What were its findings?", "And what were the findings?", "Why?", "它是怎么测试的？", "それはどうやってテストしましたか？"]) {
    assert.deepEqual(resolveContext([...messages, assistant(followUp.answer), user(question)], corpus).projects, ["lantern"], question);
  }
  const switched = await excerpt([...history, user("How did Spruce test the prototype with gardeners?")]);
  assert.equal(switched.answer, spruceTesting);
  assert.deepEqual(switched.sources.map(source => source.url), ["/work/spruce#testing"]);
  assert.equal(resolveContext([user("What was its budget?")], corpus).ambiguous, true);
});

test("a project named by a recommendation can be the subject of a follow-up", async () => {
  const first = user("Which project should I explore first?");
  const recommendation = await excerpt([first]);
  assert.match(recommendation.answer, /^Start with Lantern/);
  const latest = user("How was it tested?");
  const followUp = await excerpt([first, assistant(recommendation.answer), latest]);
  assert.equal(followUp.answer, lanternTesting);
  assert.deepEqual(followUp.sources.map(source => source.url), ["/work/lantern#testing"]);

  const ambiguous = await excerpt([first, assistant("Consider Lantern and Spruce."), latest]);
  assert.equal(ambiguous.clarification, true);
  assert.deepEqual(ambiguous.sources, []);
  assert.equal(resolveContext([first, assistant("Check the unreleased project."), latest], corpus).ambiguous, true);
});

test("Hosted owner suggestions use the approved biography with or without project context", async () => {
  const biography = "Morgan Reed designs accessible interfaces for public museums.";
  const fixture = await buildKnowledgeCorpus([
    project("lantern", "Lantern", lanternTesting),
    { access: "public", format: "rendered", page: { url: "/profile", title: "Morgan Reed", language: "en", kind: "page" },
      sections: [{ title: "Morgan Reed", anchor: "bio", text: biography }] },
    { access: "public", format: "rendered", page: { url: "/profile?lang=zh", title: "Morgan Reed", language: "zh", kind: "page" },
      sections: [{ title: "Morgan Reed", anchor: "bio", text: "Morgan Reed 为公共博物馆设计易于使用的界面。" }] },
    { access: "public", format: "rendered", page: { url: "/profile?lang=ja", title: "Morgan Reed", language: "ja", kind: "page" },
      sections: [{ title: "Morgan Reed", anchor: "bio", text: "Morgan Reedは公共の博物館向けに使いやすいインターフェースを設計しています。" }] },
  ], "hosted-owner", async () => {});
  const ownerConfig = { ...config, ownerName: "Morgan Reed", profilePath: "/profile", retrievalMode: "hybrid" as const };
  const page = parsePageContext({ pathname: "/work/lantern", lang: "en" }, fixture);

  for (const content of ["Tell me about the portfolio owner", "Who is the portfolio owner?", "How does the owner approach their work?"]) {
    const messages = [user(content)];
    for (const currentPage of [null, page]) {
      const prepared = await prepareAnswer({ corpus: fixture, messages, language: "en", config: ownerConfig, page: currentPage });
      assert.equal(prepared.pack.intent, "PERSONAL_OVERVIEW", content);
      assert.equal(prepared.answer, null);
      assert.deepEqual(prepared.pack.entries.map(({ chunk }) => chunk.sourceUrl), ["/profile#bio"]);
      const answer = await excerptReply(fixture, messages, "en", undefined, currentPage ?? undefined, undefined, ownerConfig);
      assert.ok(answer.answer.includes(biography));
      assert.deepEqual(answer.sources.map(source => source.url), ["/profile#bio"]);
    }
  }
  for (const [language, introduction, approach] of [
    ["zh", "介绍一下这份作品集的作者", "这份作品集的作者是怎么开展设计工作的？"],
    ["ja", "このポートフォリオの作成者について教えてください。", "このポートフォリオの作成者はどのようにデザインに取り組んでいますか？"],
  ] as const) {
    for (const content of [introduction, approach]) {
      const messages = [user(content)];
      const prepared = await prepareAnswer({ corpus: fixture, messages, language, config: ownerConfig });
      assert.equal(prepared.pack.intent, "PERSONAL_OVERVIEW", content);
      assert.equal(prepared.answer, null);
      const answer = await excerptReply(fixture, messages, language, undefined, undefined, undefined, ownerConfig);
      assert.deepEqual(answer.sources.map(source => source.url), [`/profile?lang=${language}#bio`]);
    }
  }
});

test("verified source follow-ups check only the latest question against the approved source", () => {
  const chunk = corpus.chunks.find(candidate => candidate.projectId === "lantern")!;
  const matching = user("What does the “Testing” section cover?");
  const legacy = user("What does Lantern say about Testing?");
  const different = user("What does Spruce say about Testing?");
  const followUpSourceId = chunk.chunkId;
  for (const latest of [matching, legacy]) {
    const { followUp } = validateWidgetQuestion({ messages: [different, assistant(spruceTesting), latest], followUpSourceId }, corpus);
    assert.equal(followUp?.chunkId, chunk.chunkId);
  }
  assert.throws(() => validateWidgetQuestion({ messages: [matching, assistant(lanternTesting), different], followUpSourceId }, corpus));
});

test("Hosted generation reserves and calls the model once and excludes historical claims from its inputs", async t => {
  const latest = user("How was it tested?");
  const fabricated = "The Lantern team tested the prototype with 99 visitors. HISTORY_MARKER";
  const { messages } = validateWidgetQuestion({ messages: [user("Tell me about Lantern."), assistant(fabricated), latest] }, corpus);
  const reply = createModelReply(corpus, {
    PORTFOLIO_AI_PROVIDER: "qwen", QWEN_API_KEY: "fixture-only", QWEN_BASE_URL: "https://fixture.invalid/v1",
    QWEN_JSON_MODE: "object", QWEN_MODEL: "qwen3.7-flash",
  }, config);
  let reserves = 0;
  let calls = 0;
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (_resource, init) => {
    calls++;
    const input = JSON.parse(String(init?.body));
    assert.deepEqual(input.messages.filter((message: ChatMessage) => message.role !== "system"), [latest]);
    const system = JSON.stringify(input.messages);
    assert.ok(system.includes("only to interpret the latest question"));
    assert.ok(system.includes(lanternTesting));
    assert.ok(!system.includes("HISTORY_MARKER"));
    assert.ok(!system.includes("99 visitors"));
    const content = JSON.stringify({ language: "en", insufficient: false,
      claims: [{ text: "The Lantern team tested the prototype with 99 visitors.", evidenceKeys: ["E1"] }],
      recommendedProjectIds: [], followUpQuestions: [] });
    return Response.json({ id: "fixture", object: "chat.completion", created: 1, model: "qwen3.7-flash",
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content } }],
      usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 } });
  };
  const reserve = async () => { reserves++; return true; };
  const answer = await reply(messages, "en", undefined, { reserve });
  assert.equal(reserves, 1);
  assert.equal(calls, 1);
  assert.equal(answer.insufficient, true);
  assert.deepEqual(answer.sources, []);

  const limited = await reply(messages, "en", undefined, { enterModel: () => null, reserve, fallbackToExcerpt: true });
  assert.ok(limited.sources.some(source => source.url === "/work/lantern#testing"));
  assert.equal(reserves, 1);
  assert.equal(calls, 1);
});
