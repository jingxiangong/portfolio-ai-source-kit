const assert = require("node:assert/strict");
const dns = require("node:dns/promises");
const { EventEmitter } = require("node:events");
const { appendFileSync } = require("node:fs");
const https = require("node:https");
const { syncBuiltinESMExports } = require("node:module");
const { Readable } = require("node:stream");
const delegate = globalThis.fetch;
const guardedHosts = new Set(["atlas-model.invalid", "custom-model.fixture.invalid"]);
const pinnedFixtureAddress = "93.184.215.14";
const mark = kind => {
  if (process.env.TEST_ATLAS_REQUEST_LOG) appendFileSync(process.env.TEST_ATLAS_REQUEST_LOG, kind + "\n");
};
let firewallChecks = 0;
let quotaChecks = 0;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (url.hostname === "assistant-fixture.vercel.app") {
    mark("firewall");
    assert.equal(url.pathname, "/.well-known/vercel/rate-limit-api/portfolio-ai-qwen");
    assert.equal(init.method, "GET");
    assert.equal(init.body, undefined);
    assert.match(new Headers(init.headers).get("x-vercel-rate-limit-key"), /^portfolio-ai-qwen-[a-f0-9]{64}$/u);
    const mode = process.env.TEST_ATLAS_FIREWALL_MODE;
    return new Response(null, { status: mode === "missing" ? 404 : mode === "unavailable" ? 503 : ++firewallChecks === 1 ? 204 : 429 });
  }
  const sharedDatabase = process.env.TEST_ATLAS_SHARED_SUPABASE === "1";
  if (url.hostname === "question-log-fixture.supabase.co" || url.hostname === "second-log-fixture.supabase.co" ||
      (sharedDatabase && url.hostname === "fixture.supabase.co" && url.pathname === "/rest/v1/portfolio_ai_question_log")) {
    assert.equal(url.pathname, "/rest/v1/portfolio_ai_question_log");
    assert.equal(init.method, "POST");
    const second = process.env.TEST_ATLAS_SECOND_HOST === "1";
    assert.equal(url.hostname, sharedDatabase ? "fixture.supabase.co" : second ? "second-log-fixture.supabase.co" : "question-log-fixture.supabase.co");
    assert.equal(init.redirect, "error");
    const key = new Headers(init.headers).get("apikey");
    if (key === "sb_secret_revoked_log_fixture") {
      mark("question-log unauthorized");
      return Response.json({ message: `Rejected credential ${key}` }, { status: 401 });
    }
    assert.equal(key, sharedDatabase ? "sb_secret_atlas_fixture" : second ? "sb_secret_second_log_fixture" : "sb_secret_question_log_fixture");
    const event = JSON.parse(init.body);
    if (process.env.TEST_ATLAS_QUESTION_LOG_SCHEMA === "legacy" && "answer" in event) {
      mark("question-log rejected answer column");
      return Response.json({ code: "PGRST204", message: "Could not find the 'answer' column of 'portfolio_ai_question_log' in the schema cache" }, { status: 400 });
    }
    mark("question-log " + JSON.stringify(event));
    return new Response(null, { status: 201 });
  }
  if (url.hostname === "fixture.supabase.co") {
    mark("supabase");
    if (init.headers.apikey === "sb_secret_revoked_quota_fixture") {
      assert.equal(url.pathname, "/rest/v1/rpc/portfolio_ai_reserve_quota");
      return Response.json({ message: `Rejected credential ${init.headers.apikey}` }, { status: 401 });
    }
    assert.equal(init.headers.apikey, "sb_secret_atlas_fixture");
    assert.equal(init.redirect, "error");
    if (url.pathname === "/rest/v1/rpc/portfolio_ai_reserve_quota") {
      const quota = JSON.parse(init.body);
      assert.equal(quota.p_minute_limit, 10);
      assert.equal(quota.p_daily_limit, 20);
      assert.equal(quota.p_daily_budget_usd, 2);
      assert.equal(quota.p_request_reservation_usd, 0.1007);
      if (process.env.TEST_ATLAS_QUOTA_MODE === "exhausted") return Response.json(false);
      if (process.env.TEST_ATLAS_QUOTA_MODE === "unavailable") return new Response(null, {status:503});
      if (process.env.TEST_ATLAS_QUOTA_MODE === "single") return Response.json(++quotaChecks === 1);
      return Response.json(true);
    }
    assert.fail("Quota credentials must not write visitor logs");
  }
  if (url.hostname === "analytics-fixture.supabase.co") {
    assert.equal(url.pathname, "/rest/v1/portfolio_ai_events");
    assert.equal(new Headers(init.headers).get("apikey"), "sb_secret_atlas_analytics_fixture");
    const event = JSON.parse(init.body);
    assert.ok(!("messages" in event) && !("answer" in event));
    mark("native-analytics " + JSON.stringify(event));
    return new Response(null, { status: 201 });
  }
  const qwenPreset = url.hostname === "dashscope-intl.aliyuncs.com";
  const openAI = url.hostname === "api.openai.com";
  const custom = url.hostname === "custom-model.fixture.invalid";
  if (!guardedHosts.has(url.hostname) && !qwenPreset && !openAI) {
    if (process.env.TEST_ATLAS_LOCAL_ONLY === "1") assert.equal(url.hostname, "127.0.0.1", "The fixture attempted an unexpected outbound connection");
    return delegate(input, init);
  }
  mark(custom ? "custom" : openAI ? "openai" : "qwen");
  assert.equal(init.redirect, "error");
  assert.ok(!process.env.TEST_ATLAS_QUOTA_MODE ||
    (process.env.TEST_ATLAS_QUOTA_MODE === "single" && quotaChecks === 1), "model must not be called when shared quota fails");
  const auth = new Headers(init.headers).get("authorization");
  if (auth === "Bearer revoked-provider-fixture") return Response.json({ error: { message: `Rejected credential ${auth}` } }, { status: 401 });
  if (process.env.TEST_ATLAS_PROVIDER_UNAVAILABLE) return new Response(null, { status: 503 });
  const request = JSON.parse(init.body);
  if (qwenPreset || openAI) {
    assert.equal(auth, "Bearer fixture-only");
    assert.equal(url.pathname, openAI ? "/v1/responses" : "/compatible-mode/v1/chat/completions");
    assert.equal(request.model, openAI ? "gpt-4o-mini" : "qwen3.7-flash");
  }
  if (custom) {
    assert.equal(auth, "Bearer fixture-custom-secret-key");
    assert.equal(url.pathname, "/v1/chat/completions");
    assert.equal(request.model, "fixture-custom-model-v1");
    assert.equal(request.response_format.type, "json_schema");
    assert.equal(request.enable_thinking, undefined);
  }
  const messages = openAI ? request.input : request.messages;
  const content = item => typeof item.content === "string" ? item.content : item.content.map(part => part.text).join("\n");
  const prompt = content(messages.find(message => message.role === "system" || message.role === "developer"));
  const query = content(messages.filter(message => message.role === "user").at(-1));
  assert.ok(!/(?:undisclosed|requires access)/iu.test(prompt));
  const entries = prompt.split("\n").flatMap(line => {
    try { const item = JSON.parse(line); return item.key && item.text ? [item] : []; } catch { return []; }
  });
  const lantern = entries.find(entry => entry.project === "lantern" && /six libraries/u.test(entry.text));
  const lanternOverview = entries.find(entry => entry.project === "lantern" && /step-free routes/u.test(entry.text));
  const signal = entries.find(entry => entry.project === "signal" && /colored arrival indicators/u.test(entry.text));
  if (query.includes("Cancellation fixture")) await new Promise(resolve => setTimeout(resolve, 2200));
  const claim = (text, evidence) => ({ text, evidenceKeys: [evidence.key] });
  const claims = [];
  if (/compare/iu.test(query) && lanternOverview) claims.push(claim("Lantern helps people find step-free routes through public buildings.", lanternOverview));
  else if (/lantern|tactile|libraries/u.test(query.toLowerCase()) && lantern) claims.push(claim("The Lantern team tested tactile signs at six libraries.", lantern));
  if (/signal/u.test(query.toLowerCase()) && signal) claims.push(claim("Signal uses colored arrival indicators.", signal));
  if (custom && process.env.TEST_ATLAS_CUSTOM_ECHO === "1" && claims.length) claims[0].text = "fixture-custom-secret-key";
  const output = { language: "en", insufficient: claims.length === 0, claims, recommendedProjectIds: [],
    followUpQuestions: claims.length ? ["What did the Lantern team test?"] : [] };
  if (openAI) {
    return Response.json({ id: "fixture-openai", object: "response", created_at: 1700000000, model: "gpt-4o-mini", status: "completed",
      output: [{ type: "message", role: "assistant", id: "fixture-message",
        content: [{ type: "output_text", text: JSON.stringify(output), annotations: [] }] }],
      usage: { input_tokens: 600, output_tokens: 70, total_tokens: 670 } });
  }
  return Response.json({ id: "fixture-atlas", object: "chat.completion", created: 1700000000, model: "qwen3.7-flash",
    choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify(output) }, finish_reason: "stop" }],
    usage: { prompt_tokens: 600, completion_tokens: 70, total_tokens: 670 } });
};

// Stub only the named model fixtures and verify that the production transport pins DNS before sending the request.
const realLookup = dns.lookup;
dns.lookup = (hostname, options) => guardedHosts.has(hostname)
  ? Promise.resolve([{ address: pinnedFixtureAddress, family: 4 }])
  : realLookup(hostname, options);
const realRequest = https.request;
https.request = (url, options, receive) => {
  if (!(url instanceof URL) || !guardedHosts.has(url.hostname)) return realRequest(url, options, receive);
  assert.equal(options.servername, url.hostname);
  assert.equal(options.rejectUnauthorized, true);
  assert.equal(options.agent, false);
  options.lookup(url.hostname, { family: 4 }, (error, address, family) => {
    assert.ifError(error);
    assert.equal(address, pinnedFixtureAddress);
    assert.equal(family, 4);
  });
  const outgoing = new EventEmitter();
  outgoing.end = async body => {
    try {
      const response = await globalThis.fetch(url, { ...options, body, redirect: "error" });
      const incoming = Readable.from([Buffer.from(await response.arrayBuffer())]);
      incoming.statusCode = response.status;
      incoming.headers = Object.fromEntries(response.headers);
      receive(incoming);
    } catch (error) { outgoing.emit("error", error); }
  };
  return outgoing;
};
syncBuiltinESMExports();
