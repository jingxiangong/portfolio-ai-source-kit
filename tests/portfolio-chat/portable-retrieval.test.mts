import assert from "node:assert/strict";
import test from "node:test";
import { buildKnowledgeCorpus } from "../../lib/knowledge/contract";
import { captureSiteSource, verifyInBrowser } from "../../lib/knowledge/rendered";
import { b2PublicCorpus } from "../../lib/portfolio-chat/b2";
import type { ChatMessage } from "../../lib/portfolio-chat/core";
import { embeddingProvider, indexPortfolioCorpus } from "../../lib/portfolio-chat/embeddings";
import { defaultPortfolioChatConfig } from "../../lib/portfolio-chat/engine-config";
import { resolveResponseLanguage } from "../../lib/portfolio-chat/language";
import { excerptReply, validateWidgetQuestion, widgetFollowUpReply, widgetResponse } from "../../lib/portfolio-chat/source-reply";
import { launchBrowser } from "../../scripts/portfolio-knowledge/anonymous-browser.mjs";

const html = (body: string, language = "en") => `<!doctype html><html lang="${language}"><meta charset="utf-8"><body>${body}</body></html>`;
const user = (content: string): ChatMessage => ({ role: "user", content });
const assistant = (content: string): ChatMessage => ({ role: "assistant", content });
const ask = (question: string) => [user(question)];
const history = (question: string, answer: string, followUp: string) => [user(question), assistant(answer), user(followUp)];
const passage = (path: string, contains: string) => ({ kind: "answer" as const, path, contains });
const link = (path: string, href: string) => ({ kind: "link" as const, path, href });
const clarify = { kind: "clarify" } as const;
const insufficient = { kind: "insufficient" } as const;
const unresolved = { kind: "unresolved" } as const;
type Query = { label: string; messages: ChatMessage[]; expect: ReturnType<typeof passage | typeof link> | typeof clarify | typeof insufficient | typeof unresolved; probe?: boolean };
type Fixture = { id: string; pages: Record<string, string>; queries: Query[] };

const fixtures: Fixture[] = [
  {
    id: "designer",
    pages: {
      "/studio/marsh-tile": html(`<main data-portfolio-project="marsh-tile"><article><h1>Marsh Tile — Gallery Wayfinding</h1>
        <section id="overview"><h2>Overview</h2><p>Marsh Tile is a gallery wayfinding system with embossed route markers.</p>
        <a href="https://marsh-tile.example/preview">Marsh Tile</a></section>
        <section id="interviews"><h2>Research methods</h2><ol><li>We conducted contextual interviews with gallery installers.</li></ol></section>
        <section id="materials"><h2>Prototype materials</h2><p>Embossed route markers were prototyped in birch plywood.</p></section>
        <section id="events"><h2>Events</h2><p>A summer fundraiser served fruit punch.</p></section>
        <p hidden>Secret placeholder: Zebra donations covered $9,999.</p></article></main>`),
    },
    queries: [
      { label: "introduction despite a matching link", messages: ask("What is Marsh Tile?"), expect: passage("/studio/marsh-tile#overview", "embossed route markers") },
      { label: "explicit project URL", messages: ask("What is the URL for Marsh Tile?"), expect: link("/studio/marsh-tile", "https://marsh-tile.example/preview") },
      { label: "methods synonym after an introduction", messages: history("What is Marsh Tile?", "Marsh Tile is a gallery wayfinding system.", "What methodology did it use?"), expect: passage("/studio/marsh-tile#interviews", "contextual interviews") },
      { label: "hidden and invented cost remain unsupported", messages: history("What is Marsh Tile?", "Marsh Tile had a $9,999 budget.", "What was its budget?"), expect: insufficient },
      { label: "materials phrasing probe", messages: ask("What were the navigation signs made of at Marsh Tile?"), expect: passage("/studio/marsh-tile#materials", "birch plywood"), probe: true },
    ],
  },
  {
    id: "developer",
    pages: {
      "/software/pulse-ledger": html(`<main data-portfolio-project="pulse-ledger"><h1>Pulse Ledger — Field Notes</h1>
        <h2 id="overview">Overview</h2><p>Pulse Ledger is a field journal for trail crews.</p>
        <h2 id="features">Features</h2><ul><li>Offline capture saves field notes on the device until a connection returns.</li></ul>
        <h2 id="technology">Technology stack</h2><div style="display:flex;gap:8px"><span class="badge">Rust</span> <span class="badge">SQLite</span></div>
        <h2 id="architecture">Architecture</h2><dl><dt>Event store</dt><dd>It replays an append-only event log to rebuild reports.</dd></dl>
        <h2 id="calendar">Community calendar</h2><p>A summer fundraiser served fruit punch.</p></main>`),
      "/tools/grain-route": html(`<main data-portfolio-project="grain-route"><h1>Grain Route</h1><h2 id="overview">Overview</h2>
        <p>Grain Route is a delivery planner for community mills.</p><h2 id="features">Features</h2>
        <ul><li>Pickup windows help drivers schedule grain deliveries.</li></ul></main>`),
    },
    queries: [
      { label: "subjectless capabilities after a title alias", messages: history("What is pulse-ledger?", "A field journal.", "What are the capabilities?"), expect: passage("/software/pulse-ledger#features", "Offline capture") },
      { label: "technology badges with an inherited subject", messages: history("What is Pulse Ledger?", "Pulse Ledger is a field journal.", "What is its tech stack?"), expect: passage("/software/pulse-ledger#technology", "SQLite") },
      { label: "definition-list architecture", messages: ask("What is the architecture of Pulse Ledger?"), expect: passage("/software/pulse-ledger#architecture", "append-only event log") },
      { label: "explicit switch overrides older history", messages: history("What is Pulse Ledger?", "It is a field journal.", "Tell me about Grain Route."), expect: passage("/tools/grain-route#overview", "community mills") },
      { label: "new subject carries into another short question", messages: [user("What is Pulse Ledger?"), assistant("A field journal."), user("Tell me about Grain Route."), assistant("A delivery planner."), user("What are the features?")], expect: passage("/tools/grain-route#features", "Pickup windows") },
      { label: "ambiguous pronoun after two projects", messages: history("Compare Pulse Ledger and Grain Route.", "Both projects are public.", "What can it do?"), expect: clarify },
      { label: "no antecedent with multiple possible projects", messages: ask("What are its features?"), expect: clarify },
      { label: "unsupported named capability", messages: history("What is Pulse Ledger?", "A field journal.", "Does it export to PDF?"), expect: insufficient },
      { label: "offline feature phrasing probe", messages: ask("Can Pulse Ledger record entries when the network is down?"), expect: passage("/software/pulse-ledger#features", "Offline capture"), probe: true },
    ],
  },
  {
    id: "researcher",
    pages: {
      "/archive/papers/willow-heat": html(`<main><article><h1>Willow Heat</h1><section id="publications"><h2>Publications</h2>
        <p>Willow Heat publishes reproducible measurements of plant temperature.</p>
        <p><a href="https://papers.example/willow-heat">Willow Heat paper</a> describes its field experiment.</p></section>
        <section id="experiment"><h2>Field experiment</h2><table><thead><tr><th>Measurement</th><th>Value</th></tr></thead>
        <tbody><tr><th scope="row">Test plots</th><td>24</td></tr><tr><th scope="row">Exposure</th><td>Shade</td></tr></tbody></table></section>
        <section id="outcomes"><h2>Findings</h2><p>Bamboo canopies lowered median leaf surface temperature by four degrees.</p></section></article></main>`),
      "/archive/papers/birch-gust": html(`<main><h1>Birch Gust</h1><p>Birch Gust studies wind in community orchards.</p>
        <h2 id="outcomes">Findings</h2><p>Wind screens reduced average wind speed by two meters per second.</p></main>`),
    },
    queries: [
      { label: "paper URL", messages: ask("Link to the Willow Heat paper"), expect: link("/archive/papers/willow-heat", "https://papers.example/willow-heat") },
      { label: "published experiment table", messages: ask("How many test plots were used?"), expect: passage("/archive/papers/willow-heat#experiment", "24") },
      { label: "findings synonym", messages: ask("What were the research outcomes of Willow Heat?"), expect: passage("/archive/papers/willow-heat#outcomes", "four degrees") },
      { label: "unmarked named page scopes a follow-up", messages: history("Tell me about Willow Heat.", "It is a public study.", "What were the findings?"), expect: passage("/archive/papers/willow-heat#outcomes", "four degrees") },
      { label: "unmarked publication title and pronoun probe", messages: history("Tell me about Willow Heat.", "It is a public study.", "What did it find?"), expect: passage("/archive/papers/willow-heat#outcomes", "four degrees"), probe: true },
    ],
  },
  {
    id: "student",
    pages: {
      "/": html(`<main><h1>Academic Portfolio</h1><div id="education"><h2 id="academic">Education</h2>
        <p>Completed a diploma in industrial drafting at Morrow Technical College.</p></div>
        <h2 id="experience">Experience</h2><article><p>A campus placement documented workshop equipment for the lab coordinator.</p></article>
        <h2 id="skills">Skills</h2><ul><li>Technical drawing</li><li>Blueprint reading</li></ul></main>
        <footer><a href="mailto:contact@student.example">Email</a></footer>`),
    },
    queries: [
      { label: "academic-background synonym", messages: ask("What is the academic background?"), expect: passage("/#academic", "Morrow Technical College") },
      { label: "skills on an unmarked profile", messages: ask("What skills are listed?"), expect: passage("/#skills", "Blueprint reading") },
      { label: "public contact", messages: ask("What is their email address?"), expect: link("/", "mailto:contact@student.example") },
      { label: "no antecedent and no public projects", messages: ask("What are its features?"), expect: unresolved },
      { label: "unrelated topic", messages: ask("What is the boiling point of mercury?"), expect: insufficient },
    ],
  },
  {
    id: "multilingual",
    pages: {
      "/gallery/paper-orbit": html(`<main data-portfolio-project="paper-orbit"><h1>Paper Orbit</h1><h2 id="features">Features</h2>
        <p>Raised dots guide readers through tactile maps.</p></main>`),
      "/gallery/paper-orbit?lang=zh": html(`<main data-portfolio-project="paper-orbit"><h1>纸轨</h1><h2 id="features">功能</h2>
        <p>用户可以离线保存地图。</p></main>`, "zh"),
      "/gallery/paper-orbit?lang=ja": html(`<main data-portfolio-project="paper-orbit"><h1>紙の軌道</h1><h2 id="features">機能</h2>
        <p>タッチ操作で地図を拡大できます。</p></main>`, "ja"),
    },
    queries: [
      { label: "English feature and locale", messages: ask("What are the features of Paper Orbit?"), expect: passage("/gallery/paper-orbit#features", "tactile maps") },
      { label: "Chinese name and locale", messages: ask("纸轨有什么功能？"), expect: passage("/gallery/paper-orbit?lang=zh#features", "离线保存地图") },
      { label: "Japanese name and locale", messages: ask("紙の軌道の機能は何ですか？"), expect: passage("/gallery/paper-orbit?lang=ja#features", "タッチ操作") },
      { label: "cross-locale subject in history", messages: history("What is Paper Orbit?", "A map project.", "その機能は何ですか？"), expect: passage("/gallery/paper-orbit?lang=ja#features", "タッチ操作") },
      { label: "cross-language phrasing probe", messages: ask("Paper Orbit の点字に似た触知記号について教えてください。"), expect: passage("/gallery/paper-orbit#features", "Raised dots"), probe: true },
    ],
  },
];

test("compare Keyword and Hybrid excerpt retrieval on five rendered fictional portfolios", { timeout: 120_000 }, async t => {
  const browser = await launchBrowser(["--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>"]);
  const captured = await (async () => {
    try {
      const portfolios = [];
      for (const fixture of fixtures) {
        const origin = `https://${fixture.id}.fixture.example`;
        const load = async (url: string) => {
          const body = url.startsWith(origin + "/") && fixture.pages[url.slice(origin.length)];
          assert.ok(body, `Unexpected fixture resource: ${url}`);
          return { status: 200, contentType: "text/html; charset=utf-8", body };
        };
        const sources = [];
        for (const path of Object.keys(fixture.pages)) sources.push(await captureSiteSource(browser, origin, path, "hosted", load));
        const corpus = b2PublicCorpus(await buildKnowledgeCorpus(sources, fixture.id, verifyInBrowser(browser, origin, "hosted", load)), fixture.id);
        assert.ok(corpus.chunks.every(chunk => !chunk.content.includes("Zebra donations")));
        portfolios.push({ ...fixture, origin, corpus });
      }
      return portfolios;
    } finally {
      await browser.close();
    }
  })();

  const configuredTelemetry = process.env.ORT_DISABLE_TELEMETRY;
  for (const mode of ["keyword", "hybrid"] as const) {
    await t.test(mode, async t => {
      const summary = { coreCorrect: 0, coreTotal: 0, cited: 0, clarified: 0, insufficient: 0, probeCited: 0, probeTotal: 0 };
      const misses: Array<{ case: string; result: string }> = [];
      const config = { ...defaultPortfolioChatConfig, retrievalMode: mode };
      for (const fixture of captured) {
        const corpus = await indexPortfolioCorpus(fixture.corpus, embeddingProvider(undefined, mode));
        assert.equal(Boolean(corpus.embeddingIndex), mode === "hybrid");
        const approved = [...corpus.chunks.map(chunk => ({ path: chunk.sourceUrl, section: chunk.sectionTitle })),
          ...corpus.pages.map(page => ({ path: page.url, section: page.title }))];
        for (const query of fixture.queries) {
          const label = `${fixture.id} ${query.label}`;
          await t.test(label, async () => {
            const { messages } = validateWidgetQuestion({ messages: query.messages }, corpus);
            const language = resolveResponseLanguage(messages, corpus.pages[0]?.language);
            const answer = await excerptReply(corpus, messages, language, undefined, undefined, undefined, config);
            const response = widgetResponse(answer, fixture.origin, { corpus, language, messages, config });
            assert.ok(response.sources.every(source => approved.some(item => source.href === fixture.origin + item.path && source.section === item.section)));
            if (answer.insufficient) {
              assert.deepEqual(response.sources, []);
              assert.equal(response.followUpQuestions, undefined);
            }
            const expected = query.expect;
            const clarification = "clarification" in answer && answer.clarification === true;
            const outcome = answer.insufficient ? (clarification ? "clarified" : "insufficient") :
              response.sources.map(source => source.href.slice(fixture.origin.length)).join(", ") || "answer without citations";
            let correct: boolean;
            if (expected.kind === "answer" || expected.kind === "link") {
              correct = !answer.insufficient && response.sources.length === 1 && response.sources[0].href === fixture.origin + expected.path &&
                (expected.kind === "answer" ? response.answer.includes(expected.contains) :
                  Boolean(response.answerParts?.some(part => typeof part !== "string" && part.href === expected.href)));
            } else {
              correct = answer.insufficient && (expected.kind === "unresolved" || clarification === (expected.kind === "clarify"));
            }
            if (query.probe) {
              summary.probeTotal++;
              if (correct) summary.probeCited++;
            } else {
              summary.coreTotal++;
              if (correct) {
                summary.coreCorrect++;
                if (clarification) summary.clarified++;
                else if (answer.insufficient) summary.insufficient++;
                else summary.cited++;
              }
            }
            if (!correct) {
              misses.push({ case: label, result: outcome });
              // Hybrid quality is measured on the same prompts. Its ranking is
              // outside this change, while both modes must cite public sources.
              if (mode === "keyword") assert.ok(query.probe && answer.insufficient, `${outcome}: ${response.answer}`);
              return;
            }
            if (expected.kind === "answer") {
              if (query.label === "definition-list architecture") {
                assert.ok(!response.followUpQuestions?.some(question => /calendar/u.test(question)));
              }
              if (query.label === "introduction despite a matching link") {
                const followUp = response.followUpQuestions?.findIndex(question => /materials/u.test(question)) ?? -1;
                assert.ok(followUp >= 0, JSON.stringify(response.followUpQuestions));
                const request = { messages: [...messages, assistant(answer.answer), user(response.followUpQuestions![followUp])],
                  followUpSourceId: response.followUpSourceIds![followUp] };
                const { followUp: chunk } = validateWidgetQuestion(request, corpus);
                assert.equal(chunk?.sourceUrl, "/studio/marsh-tile#materials");
                assert.match(widgetFollowUpReply(corpus, chunk!).answer, /birch plywood/u);
              }
            }
          });
        }
      }
      assert.equal(process.env.ORT_DISABLE_TELEMETRY, mode === "hybrid" ? configuredTelemetry ?? "1" : configuredTelemetry);
      t.diagnostic(`${mode}, Model Off: ${JSON.stringify(summary)}`);
      if (misses.length) t.diagnostic(`${mode} misses: ${JSON.stringify(misses)}`);
    });
  }
});
