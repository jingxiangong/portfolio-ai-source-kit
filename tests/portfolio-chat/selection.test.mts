import assert from "node:assert/strict";
import test from "node:test";
import { buildKnowledgeCorpus } from "../../lib/knowledge/contract";
import { createModelReply, excerptReply, validateWidgetQuestion } from "../../lib/portfolio-chat/source-reply";

const padding = "a".repeat(2960);
const adjacent = "enamel samples remained cool during the trial.";
const cjk = "海辺で風速を毎日測定しました。".repeat(70) + "潮風の影響を確認するため、異なる高さの風速計を使用しました。" + "風速を記録しました。".repeat(230);
const placeholder = "This section is a placeholder for the workshop case study. In a full implementation, this section would describe its methodology and outcomes.";
const corpus = await buildKnowledgeCorpus([
  {
    access: "public", format: "rendered",
    page: { url: "/work/kiln", title: "Kiln", language: "en", kind: "case-study", projectId: "kiln" },
    sections: [
      { title: "Display", anchor: "display", text: placeholder },
      { title: "Tests", anchor: "tests", text: `${padding} ${adjacent}` },
      { title: "Tokens", anchor: "tokens", text: `${"m".repeat(2992)} ${"n".repeat(2992)}` },
      { title: "Studies", anchor: "studies", text: "The study cafe\u0301 hosted a series of public workshops." },
      { title: "Updates", anchor: "updates", text: "The team published its notes. Details forthcoming." },
    ],
  },
  {
    access: "public", format: "rendered",
    page: { url: "/work/wind?lang=ja", title: "風", language: "ja", kind: "case-study", projectId: "wind" },
    sections: [{ title: "風速調査", anchor: "study", text: cjk }],
  },
  { access: "protected", url: "/work/hidden" },
], "selection-fixture", async () => {});

const messages = [{ role: "user" as const, content: "Explain this section." }];
function select(text: string, sectionId: string, pagePath = "/work/kiln", lang?: "en" | "ja") {
  return validateWidgetQuestion({ messages, selectionContext: { pagePath, sectionId, text, lang } }, corpus);
}

test("genuine placeholder and heading selections return insufficient information without using quota", async () => {
  const model = createModelReply(corpus, {
    PORTFOLIO_AI_PROVIDER: "qwen",
    QWEN_API_KEY: "fixture-only",
    QWEN_BASE_URL: "https://fixture.invalid/v1",
    QWEN_MODEL: "qwen3.7-flash",
  });
  for (const [text, section] of [[placeholder, "display"], ["Display", "display"], ["Studies", "studies"], ["Details forthcoming.", "updates"]]) {
    const { page, quote } = select(text, section);
    const excerpt = await excerptReply(corpus, messages, "en", quote, page);
    assert.equal(excerpt.insufficient, true, text);
    assert.deepEqual(excerpt.sources, []);
    const generated = await model(messages, "en", quote, { page, reserve: async () => assert.fail("Reserved model quota") });
    assert.equal(generated.insufficient, true, text);
    assert.deepEqual(generated.sources, []);
  }
});

test("a quote can cross a compiler-generated ASCII or CJK chunk boundary", async () => {
  const chunks = corpus.chunks.filter(chunk => chunk.sectionId === "tests");
  assert.equal(chunks.length, 2);
  const text = "enamel samples remained cool during the trial.";
  assert.ok(chunks.every(chunk => !chunk.content.includes(text)));
  const { page, quote } = select(text, "tests");
  const excerpt = await excerptReply(corpus, messages, "en", quote, page);
  assert.equal(excerpt.insufficient, false);
  assert.deepEqual(excerpt.sources.map(source => source.url), ["/work/kiln#tests", "/work/kiln#tests"]);

  const japanese = corpus.chunks.filter(chunk => chunk.sectionId === "study");
  const split = japanese[0].content.slice("風速調査\n".length).length;
  assert.ok(japanese.length > 1);
  const excerptText = cjk.slice(split - 100, split + 100);
  assert.ok(japanese.every(chunk => !chunk.content.includes(excerptText)));
  const selection = select(excerptText, "study", "/work/wind", "ja");
  assert.equal((await excerptReply(corpus, messages, "ja", selection.quote, selection.page)).insufficient, false);
});

test("matching accepts whitespace and canonical Unicode and rejects fabricated selection text", () => {
  assert.ok(select("study\u00a0café\n hosted", "studies").quote);
  assert.throws(() => select("study cafe hosted", "studies"));
  assert.throws(() => select("enamel samples never became warm", "tests"));
  assert.throws(() => select(placeholder, "display", "/work/hidden"));
  assert.throws(() => select("海辺で風速を毎日測定しました。", "study", "/work/wind", "en"));
  assert.throws(() => select("the trial. Studies The study", "tests"));
  assert.ok(select("mmm nnn", "tokens").quote);
  assert.throws(() => select("mmmnnn", "tokens"));
});
