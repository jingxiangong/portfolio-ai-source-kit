import assert from "node:assert/strict";
import { test } from "node:test";
import { parseModelBaseUrl, validatedModelId } from "../../lib/portfolio-chat/model-settings.mjs";
import { createGuardedModelFetch, resolveModelIpv4 } from "../../lib/portfolio-chat/model-transport";

test("model configuration separates identifiers, credentials and HTTPS destinations", () => {
  const env = { PORTFOLIO_AI_CUSTOM_API_KEY: "fake-model-secret" };
  assert.equal(validatedModelId("team/model-v2", env), "team/model-v2");
  assert.equal(validatedModelId("fake-model-secret", env), null);
  assert.equal(validatedModelId("team/fake-model-secret", env), null);
  assert.equal(validatedModelId("ghp_fixturecredential123456789", {}), null);
  assert.equal(parseModelBaseUrl("https://models.example/v1/", true)?.href, "https://models.example/v1");
  assert.equal(parseModelBaseUrl("https://models.example:8443/v1")?.port, "8443");
  for (const endpoint of [
    "http://models.example/v1", "https://localhost/v1", "https://127.0.0.1/v1", "https://[::1]/v1",
    "https://models.internal/v1", "https://models.example:8443/v1", "https://models.example/v1#model",
    "https://models.example/v1?region=example", "https://label@models.example/v1",
    "https://models.example/v1/chat/completions",
  ]) assert.equal(parseModelBaseUrl(endpoint, true), null);
});

test("model DNS resolution accepts only a nonempty set of public IPv4 candidates", async () => {
  const address = "93.184.215.14";
  assert.equal(await resolveModelIpv4("models.example", async (hostname, options) => {
    assert.equal(hostname, "models.example");
    assert.deepEqual(options, { family: 4, all: true });
    return [{ address, family: 4 }];
  }), address);
  for (const addresses of [[], ...["127.0.0.1", "10.0.0.1", "169.254.1.1", "198.51.100.1", "224.0.0.1"].map(blocked => [
    { address, family: 4 }, { address: blocked, family: 4 },
  ])]) await assert.rejects(resolveModelIpv4("models.example", async () => addresses), /public IPv4/);
});

test("guarded model requests never forward credentials to a different URL or follow a redirect", async () => {
  let calls = 0;
  const send = createGuardedModelFetch(new URL("https://models.example/v1"), async (_input, init) => {
    calls++;
    assert.equal(init?.redirect, "error");
    return new Response(null, { status: 307, headers: { location: "https://other.example/v1/chat/completions" } });
  });
  const init = { method: "POST", headers: { authorization: "Bearer fixture-only" } };
  await assert.rejects(send("https://other.example/v1/chat/completions", init), /destination/);
  await assert.rejects(send("https://models.example/v1/models", init), /destination/);
  await assert.rejects(send("https://models.example/v1/chat/completions"), /destination/);
  assert.equal(calls, 0);
  await assert.rejects(send("https://models.example/v1/chat/completions", init), /redirects/);
  assert.equal(calls, 1);
});
