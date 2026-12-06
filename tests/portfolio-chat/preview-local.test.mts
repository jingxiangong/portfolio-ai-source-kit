import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { on, once } from "node:events";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import type { HTTPRequest } from "puppeteer";
import { hostedModelEnvFile } from "../../lib/hosted/model-env.mjs";
import { buildKnowledgeCorpus, type KnowledgeSource } from "../../lib/knowledge/contract";
import { embeddingModelDirectory } from "../../lib/portfolio-chat/embedding-model.mjs";
import { launchBrowser } from "../../scripts/portfolio-knowledge/anonymous-browser.mjs";
import { excerptReply, validateWidgetQuestion, widgetFollowUpReply, widgetResponse } from "../../lib/portfolio-chat/source-reply";

const portfolioOrigin = "http://127.0.0.1:5173";
const article = "The prototype used a recycled steel frame.";
const project: KnowledgeSource = {
  access: "public", format: "rendered",
  page: { url: "/work/lantern", title: "Lantern", projectId: "lantern", language: "en", kind: "case-study" },
  sections: [{ title: "Lantern", text: "Seasonal tide tables organize volunteer walks." }],
};

async function startPreview(t: TestContext, model = false, origin = portfolioOrigin, extraSources: KnowledgeSource[] = [],
  retrievalMode = "hybrid", modelEnv?: string) {
  const corpus = await buildKnowledgeCorpus([{
    access: "public", format: "rendered",
    page: { url: "/projects", title: "Projects", language: "en", kind: "page" },
    sections: [{ title: "Materials", anchor: "materials", text: article }],
  }, ...extraSources], "local-preview", async () => {});
  const root = await mkdtemp(join(tmpdir(), "portfolio-chat-preview-"));
  const directory = join(root, ".portfolio-knowledge");
  const file = join(directory, "local-preview.json");
  await mkdir(directory);
  await writeFile(file, JSON.stringify({ origin, corpus }));
  if (modelEnv) await writeFile(join(root, hostedModelEnvFile), modelEnv);
  if (retrievalMode === "hybrid") await cp(embeddingModelDirectory, join(root, embeddingModelDirectory), { recursive: true });
  const dependencies = new URL("../../node_modules/tsx/dist/loader.mjs", import.meta.url).href;
  const script = fileURLToPath(new URL("../../scripts/portfolio-chat/preview-local.mts", import.meta.url));
  const fixture = fileURLToPath(new URL("../fixtures/mock-local-preview.cjs", import.meta.url));
  const prefix = model ? ["--require", fixture] : [];
  const args = model ? ["--model"] : [];
  const child = spawn(process.execPath, [...prefix, "--import", dependencies, script, "--port", "0", ...args], {
    cwd: root, stdio: ["ignore", "pipe", "inherit"], windowsHide: true, env: {
      ...process.env,
      PORTFOLIO_RETRIEVAL_MODE: retrievalMode,
      PORTFOLIO_HOSTED_MODEL: model ? "1" : undefined,
      ...(model ? {
        PORTFOLIO_AI_PROVIDER: "qwen", QWEN_API_KEY: "test-preview-credential", QWEN_BASE_URL: "https://preview-fixture.invalid/v1",
        QWEN_JSON_MODE: "object", QWEN_MODEL: "qwen3.7-flash", QWEN_ENABLE_THINKING: "false",
      } : {}),
    },
  });
  const done = once(child, "exit");
  const lines = createInterface({ input: child.stdout });
  t.after(async () => {
    lines.close();
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await done;
    await rm(root, { recursive: true, force: true, maxRetries: 4 });
  });
  for await (const [line] of on(lines, "line", { close: ["close"], signal: AbortSignal.timeout(30_000) })) {
    const chatUrl = /^Local chat preview: (http:\/\/127\.0\.0\.1:\d+\/)$/u.exec(line)?.[1];
    if (!chatUrl) continue;
    const request = (content: string, origin = new URL(chatUrl).origin, selectionContext?: object) => fetch(new URL("api/preview", chatUrl), {
      method: "POST",
      headers: { Origin: origin, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content }], selectionContext }),
    });
    return { chatUrl, request };
  }
  throw new Error("Chat preview should start");
}

test("local chat returns a source excerpt and links only to an approved portfolio page", async t => {
  const { chatUrl, request } = await startPreview(t, false, portfolioOrigin, [{
    access: "public", format: "rendered",
    page: { url: "/", title: "Profile", language: "en", kind: "page", publicContacts: {
      email: "hello@example.com", linkedIn: "https://www.linkedin.com/in/portfolio-fixture/",
    } },
    sections: [{ title: "Profile", text: "A designer who makes maps." }],
  }]);
  const chatPage = await fetch(chatUrl);
  assert.equal(chatPage.status, 200);
  assert.ok(chatPage.headers.get("Content-Security-Policy")?.endsWith(`frame-ancestors ${portfolioOrigin}`));
  assert.equal((await fetch(new URL("embed.js", chatUrl))).status, 200);
  assert.equal((await fetch(new URL("widget/sparkles.svg", chatUrl))).headers.get("Content-Type"), "image/svg+xml");
  const reply = await request("recycled steel");
  assert.equal(reply.status, 200);
  assert.deepEqual(await reply.json(), {
    answer: article, sources: [{ section: "Materials", href: `${portfolioOrigin}/projects#materials` }],
  });
  const unsupported = await request("Which spacecraft flew past Neptune?");
  assert.equal(unsupported.status, 200);
  const result = await unsupported.json();
  assert.match(result.answer, /does not provide enough information/);
  assert.deepEqual(result.sources, []);
  const quote = { pagePath: "/projects", sectionId: "materials", text: "recycled steel frame" };
  const quoted = await request("Explain this quote", undefined, quote);
  assert.equal(quoted.status, 200);
  assert.deepEqual(await quoted.json(), {
    answer: article, sources: [{ section: "Materials", href: `${portfolioOrigin}/projects#materials` }],
  });
  assert.equal((await request("Explain this quote", undefined, { ...quote, text: "unpublished notes" })).status, 400);
  for (const [question, value] of [
    ["can i know his linkedin", "https://www.linkedin.com/in/portfolio-fixture/"],
    ["what his email", "hello@example.com"],
  ]) {
    const contact = await request(question);
    assert.equal(contact.status, 200);
    const result = await contact.json();
    assert.ok(result.answer.includes(value));
    assert.deepEqual(result.sources, [{ section: "Profile", href: portfolioOrigin + "/" }]);
  }
  const ownEmail = await (await request("what your email")).json();
  assert.equal(ownEmail.answer, "hello@example.com");
  assert.deepEqual(ownEmail.answerParts, [{ text: "hello@example.com", href: "mailto:hello@example.com" }]);
  assert.equal((await request("recycled steel", portfolioOrigin)).status, 403);
  assert.equal((await fetch(new URL(".portfolio-knowledge/local-preview.json", chatUrl))).status, 404);
});

test("keyword-only preview works without model files and declines unsupported details", async t => {
  const { request } = await startPreview(t, false, portfolioOrigin, [project], "keyword");
  const supported = await request("steel recycled frame");
  assert.equal(supported.status, 200);
  assert.equal((await supported.json()).answer, article);
  const unsupported = await request("What was the budget for the recycled steel prototype?");
  assert.equal(unsupported.status, 200);
  assert.deepEqual((await unsupported.json()).sources, []);
  const start = await (await request("Which project should I explore first?")).json();
  assert.match(start.answer, /Start with Lantern/);
  assert.equal(start.sources[0].href, `${portfolioOrigin}/work/lantern`);
});

test("turning Hosted AI off in the runtime file keeps local preview in excerpt mode", async t => {
  const { request } = await startPreview(t, true, portfolioOrigin, [], "keyword", "PORTFOLIO_HOSTED_MODEL=0\n");
  const reply = await request("steel recycled frame");
  assert.equal(reply.status, 200);
  assert.deepEqual(await reply.json(), {
    answer: article, sources: [{ section: "Materials", href: `${portfolioOrigin}/projects#materials` }],
  });
});

test("the widget renders visible web and email links without unsafe destinations", () => {
  const text = "Open [the guide](</files/guide.pdf>), https://docs.example.org/guide, or email hello@example.com. [Invalid](javascript:void(0))";
  const reply = widgetResponse({ answer: text, sources: [] }, portfolioOrigin);
  assert.deepEqual(reply.answerParts?.filter(part => typeof part !== "string"), [
    { text: "the guide", href: `${portfolioOrigin}/files/guide.pdf` },
    { text: "https://docs.example.org/guide", href: "https://docs.example.org/guide" },
    { text: "hello@example.com", href: "mailto:hello@example.com" },
  ]);
  assert.equal(reply.answer, `Open the guide (${portfolioOrigin}/files/guide.pdf), https://docs.example.org/guide, or email hello@example.com. [Invalid](javascript:void(0))`);
});

test("standalone Hosted follow-ups open the exact public section even with duplicate headings", async () => {
  const source = (id: string, title: string, material: string, research: string): KnowledgeSource => ({
    access: "public", format: "rendered",
    page: { url: `/work/${id}`, title, projectId: id, language: "en", kind: "case-study" },
    sections: [{ title: "Materials", anchor: "materials", text: material }, { title: "Research", anchor: "research", text: research }],
  });
  const research = "The Oak team interviewed park guides about the prototype housing at six trail entrances.";
  const corpus = await buildKnowledgeCorpus([
    source("oak", "Oak", "The prototype featured an anodized aluminum housing.", research),
    source("cedar", "Cedar", "The prototype featured a recycled plastic enclosure.", "The Cedar team ran surveys at the railway terminal."),
  ], "local-preview", async () => {});
  const first = widgetResponse({ answer: "An anodized aluminum housing.", sources: [{ section: "Materials", url: "/work/oak#materials" }] }, portfolioOrigin,
    { corpus, language: "en", messages: [{ role: "user", content: "What was the housing made of?" }] });
  assert.deepEqual(first.followUpQuestions, ["What does the “Research” section cover?"]);
  const original = { answer: first.answer, sources: [{ section: "Materials", url: "/work/oak#materials" }] };
  assert.equal(widgetResponse(original, portfolioOrigin, { corpus, language: "en", messages: [
    { role: "user", content: "What does the research section cover?" },
    { role: "assistant", content: research },
    { role: "user", content: "What was the housing made of?" },
  ] }).followUpQuestions, undefined);
  const request = { messages: [{ role: "user", content: first.followUpQuestions![0] }], followUpSourceId: first.followUpSourceIds![0] };
  const { followUp } = validateWidgetQuestion(request, corpus);
  assert.ok(followUp);
  const result = widgetFollowUpReply(corpus, followUp);
  assert.equal(result.answer, research);
  assert.equal(result.sources[0].url, "/work/oak#research");
  assert.ok(validateWidgetQuestion({ ...request, messages: [{ role: "user", content: "What does Oak say about Research?" }] }, corpus).followUp);
  assert.throws(() => validateWidgetQuestion({ ...request, messages: [{ role: "user", content: "What does Cedar say about Research?" }] }, corpus));
  assert.throws(() => validateWidgetQuestion(request, { ...corpus, pages: corpus.pages.filter(page => page.url !== "/work/oak") }));
});

test("the embedded widget keeps a scrollable transcript and sends only recent completed turns", { timeout: 60_000 }, async t => {
  let embedUrl = "";
  const research = "The Lantern team tested tactile signs at six libraries.";
  const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html");
    response.end(`<!doctype html><title>Portfolio fixture</title>
      <main><section id="case-study" style="margin-top: 80px">
        <h2 id="research">Research</h2><p id="passage">${research}</p>
      </section></main><script src="${embedUrl}" defer></script>`);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); server.closeAllConnections(); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const { chatUrl } = await startPreview(t, false, origin, [{
    access: "public", format: "rendered",
    page: { url: "/projects/lantern", title: "Lantern", language: "en", kind: "case-study", projectId: "lantern",
      publicLinks: [{ label: "Lantern demo", href: "/prototype.pdf" }] },
    sections: [{ title: "Research", anchor: "research", text: research },
      { title: "Materials", anchor: "materials", text: "The Lantern signs used aluminum frames with molded tactile markings." }],
  }], "keyword");
  embedUrl = new URL("embed.js", chatUrl).href;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 900, height: 800 });
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(String(error)));
  await page.goto(`${origin}/projects/lantern?tracking=example#research`);
  assert.deepEqual(pageErrors, []);
  assert.equal(await page.$eval("portfolio-ai-preview", host => host.shadowRoot?.querySelector("iframe")), null);
  const action = "portfolio-ai-preview >>> .selection-action";
  const askAboutSelection = async () => {
    await page.$eval("#passage", passage => {
      const range = document.createRange();
      range.selectNodeContents(passage);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await page.waitForSelector(action, { visible: true });
    assert.equal(await page.$eval(action, button => button.textContent?.trim()), "Ask AI Kit");
    await page.click(action);
  };
  await askAboutSelection();
  const panel = await page.waitForFrame(frame => frame.url() === chatUrl);
  await panel.waitForSelector("#quote", { visible: true });
  assert.equal(await panel.$eval("#quote-text", quote => quote.textContent), research);
  assert.equal(await panel.$eval("#question", input => input === document.activeElement), true);
  for (const [siteLanguage, frameLanguage, prompt] of [
    ["zh-CN", "zh", "推荐先看哪个项目？"],
    ["ja", "ja", "まずどのプロジェクトを見ればいいですか？"],
    ["en", "en", "Which project should I explore first?"],
  ]) {
    await page.evaluate(language => { document.documentElement.lang = language; }, siteLanguage);
    await panel.waitForFunction(language => document.documentElement.lang === language, {}, frameLanguage);
    assert.ok((await panel.$$eval(".suggestions button", buttons => buttons.map(button => button.textContent?.trim()))).includes(prompt));
  }
  assert.equal(await panel.$eval("#quote-text", quote => quote.textContent), research);
  await page.setViewport({ width: 1280, height: 800 });
  const send = async (trigger = 'form button[type="submit"]') => {
    const replies = await panel.$$eval("#messages .assistant", nodes => nodes.length);
    const sent = page.waitForRequest(request => new URL(request.url()).pathname === "/api/preview" && request.method() === "POST");
    await panel.click(trigger);
    const request = await sent;
    await panel.waitForFunction(count => document.querySelectorAll("#messages .assistant").length === count + 1, {}, replies);
    return request.fetchPostData().then(data => JSON.parse(data!));
  };
  const ask = async (text: string) => {
    await panel.type("#question", text);
    return send();
  };

  const question = "How was it tested?";
  await panel.type("#question", question);
  await panel.click("#remove-quote");
  await panel.waitForSelector("#quote", { hidden: true });
  assert.equal(await panel.$eval("#question", input => (input as HTMLTextAreaElement).value), question);
  await askAboutSelection();
  await panel.waitForSelector("#quote", { visible: true });
  assert.deepEqual(await send(), {
    messages: [{ role: "user", content: question }],
    selectionContext: { pagePath: "/projects/lantern", sectionId: "case-study", text: research },
  });
  const lastAnswer = "#messages .assistant:last-child";
  await panel.waitForSelector("#quote", { hidden: true });
  await panel.waitForSelector(".user .messageQuote", { visible: true });
  assert.equal(await panel.$eval(".user .messageQuote span", quote => quote.textContent), research);
  assert.equal(await panel.$eval(`${lastAnswer} .answer`, answer => answer.textContent), research);
  assert.equal(await panel.$eval(".sources a", link => link.getAttribute("href")), `${origin}/projects/lantern#research`);

  await page.evaluate(() => history.pushState(null, "", "/unapproved"));
  const materialsQuestion = "What does the “Materials” section cover?";
  const followUpRequest = await send(".followups button");
  assert.deepEqual(followUpRequest.messages, [{ role: "user", content: question }, { role: "assistant", content: research },
    { role: "user", content: materialsQuestion }]);
  assert.match(followUpRequest.followUpSourceId, /^[a-f0-9]{24}$/u);
  assert.equal(followUpRequest.pageContext, undefined);
  assert.ok(await panel.$(`${lastAnswer} .sources a[href="${origin}/projects/lantern#materials"]`));
  assert.equal(await panel.$(`${lastAnswer} .followups`), null);

  const followUp = await ask(question);
  assert.equal(followUp.messages.length, 5);
  assert.equal(followUp.pageContext, undefined);
  assert.equal(followUp.selectionContext, undefined);
  assert.equal(await panel.$eval(`${lastAnswer} .sources a`, link => link.getAttribute("href")), `${origin}/projects/lantern#research`);
  assert.equal(await panel.$(`${lastAnswer} .followups`), null);

  await page.evaluate(() => history.pushState(null, "", "/projects/lantern?lang=en"));
  const scoped = await ask("How was it tested in Norway?");
  assert.deepEqual(scoped.pageContext, { pathname: "/projects/lantern", lang: "en" });
  assert.match(await panel.$eval(`${lastAnswer} .answer`, reply => reply.textContent ?? ""), /does not provide enough information/iu);
  assert.equal(await panel.$(`${lastAnswer} .sources a`), null);
  await ask("Open the demo link");
  const answerLink = `${lastAnswer} .answer a`;
  assert.equal(await panel.$eval(answerLink, link => link.getAttribute("href")), `${origin}/prototype.pdf`);
  const opened = browser.waitForTarget(target => target.type() === "page" && target.url() === `${origin}/prototype.pdf`);
  await panel.click(answerLink);
  await (await (await opened).page())?.close();
  await page.evaluate(() => history.pushState(null, "", "/projects"));
  const newPage = await ask("recycled steel");
  assert.deepEqual(newPage.messages.at(-1), { role: "user", content: "recycled steel" });
  assert.deepEqual(newPage.pageContext, { pathname: "/projects" });
  const capped = await ask("What projects are featured here?");
  assert.equal(capped.messages.length, 11);
  assert.equal(capped.messages[0].content, materialsQuestion);

  const longQuestion = "Which project should I explore first? " + "界".repeat(275);
  const longAnswer = "A visible answer with more detail. " + "材".repeat(400);
  const blockedRequest = Promise.withResolvers<HTTPRequest>();
  const pendingReply = Promise.withResolvers<void>();

  await page.setRequestInterception(true);
  page.on("request", async request => {
    if (new URL(request.url()).pathname !== "/api/preview" || request.method() !== "POST") return request.continue();
    const { messages } = JSON.parse((await request.fetchPostData())!);
    const content = messages.at(-1).content;
    if (content === "Temporarily rate limited") return request.respond({ status: 429, body: "Too Many Requests" });
    if (content === "Access refused") return request.respond({ status: 403, body: "Unavailable" });
    if (content === "Service unavailable") return request.respond({ status: 503, body: "Unavailable" });
    if (content === "Connection disconnected") return request.abort("internetdisconnected");
    if (content === "Pending at reset") {
      blockedRequest.resolve(request);
      await pendingReply.promise;
      return request.respond({ contentType: "application/json", body: JSON.stringify({ answer: "Stale reply" }) }).catch(() => {});
    }
    return request.respond({ contentType: "application/json", body: JSON.stringify({ answer: longAnswer }) });
  });
  const longTurn = await ask(longQuestion);
  assert.equal(longTurn.messages.length, 11);
  assert.equal(longTurn.messages[0].content, question);
  assert.ok(longTurn.messages.every(({ content }: { content: string }) => content !== materialsQuestion));
  assert.equal(longTurn.messages.at(-1).content, longQuestion);
  assert.equal(await panel.$eval(`${lastAnswer} .answer`, answer => answer.textContent), longAnswer);
  const limited = await ask("Temporarily rate limited");
  assert.equal(limited.messages.at(-3).content, longQuestion.slice(0, 240));
  assert.equal(limited.messages.at(-2).content, longAnswer.slice(0, 240));
  assert.equal(await panel.$eval(`${lastAnswer} .answer`, reply => reply.textContent), "Too many requests. Please try again later.");
  for (const [question, error] of [["Access refused", /chat access was refused/i], ["Service unavailable", /temporarily unavailable/i],
    ["Connection disconnected", /check your connection/i]] as const) {
    await ask(question);
    assert.match(await panel.$eval(`${lastAnswer} .answer`, reply => reply.textContent ?? ""), error);
  }
  const afterLimit = await ask("Continue with the latest material");
  assert.deepEqual(afterLimit.messages.slice(0, -1), limited.messages.slice(0, -1));
  const questionCount = await panel.$$eval("#messages .user", nodes => nodes.length);
  assert.equal(questionCount, 13);
  assert.ok(Math.abs(await panel.$eval("#chat-content", el => el.scrollHeight - el.scrollTop - el.clientHeight)) <= 1);
  await panel.$eval("#chat-content", el => { el.scrollTop = 0; });
  assert.equal(await panel.$eval("#chat-content", el => el.scrollTop), 0);
  assert.equal(await panel.$eval("#messages .user:first-child p", el => el.textContent), question);

  await panel.type("#question", "Pending at reset");
  await panel.click('form button[type="submit"]');
  const pendingRequest = await blockedRequest.promise;
  const cancelled = new Promise<void>((resolve, reject) => {
    const deadline = setTimeout(() => { page.off("requestfailed", onFailure); reject(new Error("The current request was not cancelled")); }, 5_000);
    function onFailure(request: typeof pendingRequest) {
      if (request !== pendingRequest) return;
      clearTimeout(deadline);
      page.off("requestfailed", onFailure);
      resolve();
    }
    page.on("requestfailed", onFailure);
  });
  await panel.click("#reset");
  pendingReply.resolve();
  await cancelled;
  assert.ok(await panel.waitForSelector("#welcome", { visible: true }));
  assert.equal(await panel.$$eval("#messages > *", nodes => nodes.length), 0);
  assert.deepEqual((await ask("New conversation")).messages, [{ role: "user", content: "New conversation" }]);

  const interrupted = await browser.newPage();
  await interrupted.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await interrupted.setRequestInterception(true);
  interrupted.on("request", async request => {
    if (request.url() === chatUrl) await request.respond({ status: 503, contentType: "text/plain", body: "Unavailable" });
    else await request.continue();
  });
  await interrupted.goto(`${origin}/projects/lantern`);
  const launcher = "portfolio-ai-preview >>> .launcher";
  await interrupted.click(launcher);
  const dismiss = "portfolio-ai-preview >>> .frame-status button";
  await interrupted.waitForSelector(dismiss, { visible: true });
  assert.equal(await interrupted.$eval("body", body => body.style.overflow), "");
  await interrupted.click(dismiss);
  await interrupted.waitForSelector(launcher, { visible: true });
  assert.equal(await interrupted.$eval("portfolio-ai-preview", host => host.shadowRoot?.querySelector("iframe")), null);
});

test("source excerpts prefer a full phrase over a number shared by another project", async () => {
  const corpus = await buildKnowledgeCorpus([
    { access: "public", format: "rendered", page: { url: "/measurements", title: "Measurements", language: "en", kind: "page" },
      sections: [{ title: "500 samples", text: "The sensor recorded 500 samples." }] },
    { access: "public", format: "rendered", page: { url: "/research", title: "Research", language: "en", kind: "page" },
      sections: [{ title: "Market data", text: "The analysis used the F&X 500 index alongside rolling averages and public economic indicators." }] },
  ], "fixture", async () => {});
  const reply = await excerptReply(corpus, [{ role: "user", content: "F&X 500" }], "en");
  assert.match(reply.answer, /F&X 500/u);
  assert.deepEqual(reply.sources.map(source => source.url), ["/research"]);
});

test("local model preview sends differently worded questions with evidence and rejects invalid citations", async t => {
  const { request } = await startPreview(t, true);
  for (const question of ["What was the frame made from?", "Which material did the team choose?", "这个原型用了什么材料？"]) {
    const reply = await request(question);
    assert.equal(reply.status, 200);
    const result = await reply.json();
    assert.match(result.answer, /recycled steel|再生钢/u);
    assert.deepEqual(result.sources, [{ section: "Materials", href: `${portfolioOrigin}/projects#materials` }]);
  }
  for (const question of ["Which spacecraft flew past Neptune?", "Where is the imaginary laboratory?"]) {
    const reply = await request(question);
    assert.equal(reply.status, 200);
    const result = await reply.json();
    assert.match(result.answer, /does not provide enough information/);
    assert.deepEqual(result.sources, []);
  }
  // Failure probes still ask for relevant evidence so they reach the provider.
  // The unrelated questions above must independently abstain before generation.
  const wrongCitation = await request("Where is the imaginary laboratory for the recycled steel frame?");
  assert.equal(wrongCitation.status, 200);
  assert.deepEqual((await wrongCitation.json()).sources, []);
  const authFailure = await request("Simulate an authentication failure. What was the recycled steel frame made from?");
  assert.equal(authFailure.status, 502);
  const message = (await authFailure.json()).error;
  assert.match(message, /HTTP 401/);
  assert.doesNotMatch(message, /synthetic private provider details/);
  for (const issue of ["Simulate an answer with unexpected fields.", "Simulate too many recommendations."]) {
    const invalidResponse = await request(`${issue} What was the recycled steel frame made from?`);
    assert.equal(invalidResponse.status, 200);
    assert.deepEqual(await invalidResponse.json(), {
      answer: article,
      excerptFallback: true,
      sources: [{ section: "Materials", href: `${portfolioOrigin}/projects#materials` }],
    });
  }
});
