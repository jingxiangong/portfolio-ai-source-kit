import assert from "node:assert/strict";
import test from "node:test";
import { buildKnowledgeCorpus } from "../../lib/knowledge/contract";
import type { ChatMessage } from "../../lib/portfolio-chat/core";
import { matchProjectNames, resolveContext } from "../../lib/portfolio-chat/retrieval";
import { excerptReply } from "../../lib/portfolio-chat/source-reply";

const projects = [
  ["field-atlas", "Field Atlas — Accessible mapping"],
  ["atlas-mobile", "Field Atlas Mobile"],
  ["iris-sensor", "Iris: Sensor network"],
  ["iris-exhibit", "Iris: Museum exhibit"],
];
const corpus = await buildKnowledgeCorpus(projects.map(([projectId, title]) => ({
  access: "public", format: "rendered",
  page: { url: "/showcase/" + projectId, title, projectId, language: "en", kind: "case-study" },
  sections: [{ title: "Overview", text: "This exhibit provides a guide for visitors." }],
})), "context-fixture", async () => {});

const user = (content: string): ChatMessage => ({ role: "user", content });
const assistant = (content: string): ChatMessage => ({ role: "assistant", content });

test("the latest public project survives pronouns, omitted subjects, and an explicit switch", () => {
  const history = [user("Tell me about FIELD–ATLAS"), assistant("It provides a guide for visitors.")];
  for (const followUp of ["What are the features?", "What does this do?", "How does it work?", "What are the main capabilities?", "機能は何ですか？"]) {
    const context = resolveContext([...history, user(followUp)], corpus);
    assert.deepEqual(context.projects, ["field-atlas"], followUp);
    assert.equal(context.ambiguous, false, followUp);
  }
  const switched = [...history, user("Now tell me about Field Atlas Mobile"), assistant("It provides a guide.")];
  assert.deepEqual(resolveContext([...switched, user("What about the architecture?")], corpus).projects, ["atlas-mobile"]);
  const reset = [...switched, user("Switch to a new topic"), assistant("How can I help?")];
  assert.equal(resolveContext([...reset, user("What are the features?")], corpus).ambiguous, true);
  assert.deepEqual(resolveContext([...reset, user("What are the features?")], corpus).projects, []);
});

test("nested entity labels and truly ambiguous public aliases are distinguished", () => {
  assert.deepEqual(matchProjectNames("Field Atlas Mobile", corpus).ids, ["atlas-mobile"]);
  assert.deepEqual(matchProjectNames("Compare Field Atlas Mobile and Field Atlas", corpus).ids, ["atlas-mobile", "field-atlas"]);
  assert.equal(resolveContext([user("Tell me about Iris")], corpus).ambiguous, true);
  assert.deepEqual(resolveContext([user("Tell me about Iris: Sensor network")], corpus).projects, ["iris-sensor"]);
  assert.equal(resolveContext([user("What does that do?")], corpus).ambiguous, true);
  assert.equal(resolveContext([user("Where is the author's school?")], corpus).ambiguous, false);
});

test("a published title can anchor keyword follow-ups without a project route or project metadata", async () => {
  const sources = await buildKnowledgeCorpus([{
    access: "public", format: "rendered",
    page: { url: "/lab/notes-seven", title: "Tidal Sediment Survey", language: "en", kind: "page" },
    sections: [{ title: "Overview", anchor: "intro", text: "The work documents sediment movement along a rapidly changing coast." },
      { title: "Results", anchor: "results", text: "Silt accumulated at the northern sampling station after the storm." }],
  }, {
    access: "public", format: "rendered",
    page: { url: "/reports/shorebirds", title: "Shorebird Observation", language: "en", kind: "page" },
    sections: [{ title: "Results", anchor: "results", text: "Three nesting pairs returned to the protected dunes." }],
  }], "page-topic", async () => {});
  const config = { ownerName: "the portfolio owner", retrievalMode: "keyword" as const };
  const history = [user("What is the Tidal Sediment Survey?")];
  const first = await excerptReply(sources, history, "en", undefined, null, undefined, config);
  assert.equal(first.sources[0]?.url, "/lab/notes-seven#intro");
  const followUp = await excerptReply(sources, [...history, assistant(first.answer), user("What were the findings?")],
    "en", undefined, null, undefined, config);
  assert.equal(followUp.sources[0]?.url, "/lab/notes-seven#results");
  assert.match(followUp.answer, /silt accumulated/iu);
});
