import assert from "node:assert/strict";
import test from "node:test";
import { buildKnowledgeCorpus } from "../../lib/knowledge/contract";
import { resolvePublishedLinkReply } from "../../lib/portfolio-chat/link-reply";
import { excerptReply } from "../../lib/portfolio-chat/source-reply";

const description = "Wayfinder helps museum visitors discover accessible exhibits and plan a route.";
const corpus = await buildKnowledgeCorpus([{
  access: "public", format: "rendered",
  page: {
    url: "/exhibits/wayfinder", title: "Wayfinder", projectId: "wayfinder", kind: "case-study", language: "en",
    publicLinks: [
      { label: "Wayfinder", href: "https://wayfinder.example/" },
      { label: "Wayfinder technical architecture", href: "https://wayfinder.example/architecture" },
      { label: "Wayfinder project guide", href: "/media/wayfinder.pdf" },
    ],
  },
  sections: [{ title: "Overview", anchor: "overview", text: description }],
}, {
  access: "public", format: "rendered",
  page: {
    url: "/", title: "Profile", kind: "page", language: "en",
    publicLinks: [{ label: "Email", href: "mailto:hello@designer.example" },
      { label: "LinkedIn", href: "https://www.linkedin.com/in/fictional-designer/" }],
  },
  sections: [{ title: "Profile", text: "I design accessible museum experiences." }],
}], "link-intent", async () => {});

test("a project name or technical topic matching a published link still asks for content", async () => {
  for (const question of ["What is Wayfinder?", "Tell me about Wayfinder", "Wayfinder technical architecture", "Where does Wayfinder's technical architecture run?"]) {
    assert.equal(resolvePublishedLinkReply(corpus, question, "en"), null, question);
  }
  const answer = await excerptReply(corpus, [{ role: "user", content: "What is Wayfinder?" }], "en", undefined, null, undefined,
    { ownerName: "the portfolio owner", retrievalMode: "keyword" });
  assert.equal(answer.answer, description);
  assert.equal(answer.sources[0]?.url, "/exhibits/wayfinder#overview");
});

test("explicit requests for a location or contact resolve verified links", () => {
  for (const [question, destination] of [
    ["What is the URL for Wayfinder?", "https://wayfinder.example/"],
    ["Where can I find the Wayfinder project guide?", "/media/wayfinder.pdf"],
    ["Open the Wayfinder project guide", "/media/wayfinder.pdf"],
    ["Wayfinder 的网址是什么？", "https://wayfinder.example/"],
    ["Wayfinder のリンクを教えてください", "https://wayfinder.example/"],
    ["What is their email address?", "mailto:hello@designer.example"],
    ["How can I contact the portfolio owner?", "mailto:hello@designer.example"],
    ["can i know his linkedin", "https://www.linkedin.com/in/fictional-designer/"],
  ]) {
    const reply = resolvePublishedLinkReply(corpus, question, "en");
    assert.ok(reply?.answer.includes(destination), question);
  }
});
