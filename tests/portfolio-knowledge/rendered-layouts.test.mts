import assert from "node:assert/strict";
import test from "node:test";
import { buildKnowledgeCorpus } from "../../lib/knowledge/contract";
import { captureSiteSource, verifyInBrowser } from "../../lib/knowledge/rendered";
import { parsePageContext } from "../../lib/portfolio-chat/b2";
import { verifySelection } from "../../lib/portfolio-chat/selection";
import { launchBrowser } from "../../scripts/portfolio-knowledge/anonymous-browser.mjs";

test("rendered capture preserves visible content in generic cards, badges, lists and tables", async t => {
  const origin = "https://portfolio.example.com";
  const path = "/experiments/air-sampler";
  const pages = new Map([
    [path, `<div role="main" data-portfolio-project="air-sampler">
      <h1>Air Sampler</h1>
      <div>The sampler monitors indoor air quality.</div>
      <div role="navigation"><div>Navigation-only words.</div></div>
      <article id="tool-card">
        <header><div role="heading" aria-level="2" id="tools">Runtime tools</div></header>
        <div>An event relay routes sensor updates between workshop devices.</div>
        <div><span style="display:inline-block">Rust</span><span style="display:inline-block">NATS</span><span hidden>Draft technology.</span></div>
        <div role="list"><div role="listitem">Restarts automatically.</div><div role="listitem">Exports raw readings.</div></div>
        <a href="/manual/relay">Read the relay handbook</a>
        <div aria-hidden="true">Private internal note.</div>
      </article>
      <div>Evening workshop notes appear here.</div>
    </div>`],
    ["/publications/calibration", `<main>
      <h1>Calibration report</h1>
      <section id="results"><h2>Measured results</h2>
        <table><tr><th>Sample</th><th>Finding</th></tr>
          <tr><td>Indoor</td><td>Four percent drift.</td></tr>
          <tr><td>Outdoor</td><td>Nine percent drift.</td></tr></table>
        <dl><dt>Counter</dt><dd>Particle readings per minute.</dd></dl>
      </section>
    </main>`],
  ]);
  const load = async (url: string) => {
    const body = pages.get(new URL(url).pathname);
    assert.ok(body, "Capture may request only the fixture pages.");
    return { status: 200, contentType: "text/html", body: '<!doctype html><html lang="en">' + body + "</html>" };
  };

  const browser = await launchBrowser(["--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>"]);
  t.after(() => browser.close());
  const sources = [];
  for (const path of pages.keys()) sources.push(await captureSiteSource(browser, origin, path, "hosted", load));
  const corpus = await buildKnowledgeCorpus(sources, "hosted", verifyInBrowser(browser, origin, "hosted", load));

  assert.equal(corpus.caseStudies[0]?.projectId, "air-sampler");
  const tools = corpus.chunks.find(chunk => chunk.sourceUrl === path + "#tools");
  assert.match(tools?.content ?? "", /routes sensor updates between workshop devices\. Rust NATS Restarts automatically\. Exports raw readings\. Read the relay handbook/u);
  assert.doesNotMatch(tools?.content ?? "", /Evening workshop notes/u);
  assert.deepEqual(corpus.pages[0]?.publicLinks, [{ label: "Read the relay handbook", href: "/manual/relay" }]);
  assert.ok(corpus.chunks.some(chunk => chunk.sourceUrl === path && chunk.content.includes("Evening workshop notes appear here.")));
  assert.doesNotMatch(corpus.chunks.map(chunk => chunk.content).join(" "), /Navigation-only|Draft technology|Private internal/u);
  assert.match(corpus.chunks.find(chunk => chunk.sourceUrl === "/publications/calibration#results")?.content ?? "",
    /Sample Finding Indoor Four percent drift\. Outdoor Nine percent drift\. Counter Particle readings per minute\./u);

  const page = parsePageContext({ pathname: path, lang: "en" }, corpus);
  assert.deepEqual(verifySelection({ pagePath: path, text: "Restarts automatically. Exports raw readings.", sectionId: "tools" }, corpus, page).chunks, [tools]);
  assert.throws(() => verifySelection({ pagePath: path, text: "indoor air quality. Evening workshop", sectionId: null }, corpus, page));
});
