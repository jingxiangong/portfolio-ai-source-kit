import assert from "node:assert/strict";
import test from "node:test";
import { buildKnowledgeCorpus } from "../../lib/knowledge/contract";
import { defaultPortfolioChatConfig } from "../../lib/portfolio-chat/engine-config";
import { retrieveEvidence } from "../../lib/portfolio-chat/retrieval";

const corpus = await buildKnowledgeCorpus([{
  access: "public", format: "rendered", page: { url: "/showcase/sky-sheets", title: "Sky Sheets", language: "en", kind: "case-study", projectId: "sky-sheets" },
  sections: [
    { title: "Capabilities", anchor: "abilities", text: "Teams can save an offline copy of each field note." },
    { title: "Export", anchor: "export", text: "The supported formats are CSV and JSON." },
    { title: "Architecture", anchor: "design", text: "The dashboard uses Scala. The import service is implemented in C++." },
    { title: "Shortcuts", anchor: "shortcuts", text: "Visitors can export notes from the menu." },
  ],
}, {
  access: "public", format: "rendered", page: { url: "/showcase/paper-kite", title: "Paper Kite — Offline copies and C#", language: "en", kind: "project-detail", projectId: "paper-kite" },
  sections: [
    { title: "Introduction", anchor: "intro", text: "A design exercise for folding graph templates." },
    { title: "Architecture", anchor: "design", text: "Built in Helsinki by workshop volunteers." },
  ],
}], "keyword-ranking-test", async () => {});

async function sources(content: string, project?: string) {
  const results = await retrieveEvidence(corpus, [{ role: "user", content }], { ...defaultPortfolioChatConfig, retrievalMode: "keyword" },
    undefined, project ? [project] : undefined);
  return results.qualifiedMatches.map(chunk => chunk.sourceUrl);
}

test("Keyword normalizes punctuation, case and plurals while prioritizing direct section evidence", async () => {
  assert.equal((await sources("OFFLINE copies?!", "sky-sheets"))[0], "/showcase/sky-sheets#abilities");
  assert.equal((await sources("What functionality is available?", "sky-sheets"))[0], "/showcase/sky-sheets#abilities");
  assert.equal((await sources("Which export formats are available?", "sky-sheets"))[0], "/showcase/sky-sheets#export");
  assert.equal((await sources("What is its tech stack?", "sky-sheets"))[0], "/showcase/sky-sheets#design");
});

test("Keyword does not cite page titles alone or turn near matches into evidence", async () => {
  assert.deepEqual(await sources("offline copy", "paper-kite"), []);
  assert.deepEqual(await sources("C#", "paper-kite"), []);
  assert.deepEqual(await sources("What is the tech stack?", "paper-kite"), []);
  assert.deepEqual(await sources("C#", "sky-sheets"), []);
  assert.deepEqual(await sources("C++", "sky-sheets"), ["/showcase/sky-sheets#design"]);
  assert.deepEqual(await sources("Which export features support video editing?", "sky-sheets"), []);
});
