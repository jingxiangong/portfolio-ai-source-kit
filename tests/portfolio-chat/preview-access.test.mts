import test from "node:test";
import assert from "node:assert/strict";
import { validPublicOrigin } from "../../lib/portfolio-chat/origin";
import { createModelRequestLimiter } from "../../lib/portfolio-chat/request-limits";
import { hostedModelQuotaBackend, modelQuotaBackend, nativeServicesAllowed, productionServicesAllowed } from "../../lib/portfolio-chat/runtime-policy";

const env = { NODE_ENV: "production", VERCEL_ENV: "preview", VERCEL_URL: "fixture.vercel.app", PORTFOLIO_AI_PROTECTED_PREVIEW: "1" };
const request = (origin = "https://fixture.vercel.app", site = "same-origin") => new Request("https://fixture.vercel.app/api/portfolio-chat", { headers: { origin, "sec-fetch-site": site } });
test("preview is explicitly opted in and bound to its deployment origin", () => {
  assert.equal(validPublicOrigin(request(), env), true);
  assert.equal(validPublicOrigin(request(), { ...env, PORTFOLIO_AI_PROTECTED_PREVIEW: "0" }), false);
  assert.equal(validPublicOrigin(request(), { ...env, VERCEL_URL: undefined }), false);
  assert.equal(validPublicOrigin(request("https://attacker.example"), env), false);
  assert.equal(validPublicOrigin(request(undefined, "cross-site"), env), false);
  assert.equal(validPublicOrigin(request(), { ...env, VERCEL_ENV: "production" }), false);
});

test("self-hosted public access requires server opt-in and its exact HTTPS origin", () => {
  const production = { NODE_ENV: "production", PORTFOLIO_AI_PUBLIC_ENABLED: "1", PORTFOLIO_AI_PUBLIC_ORIGIN: "https://fixture.vercel.app" };
  const config = { ownerName: "Morgan", allowSelfHostedPublic: true };
  assert.equal(validPublicOrigin(request(), production, config), true);
  assert.equal(validPublicOrigin(request(), production, { ownerName: "Morgan" }), false);
  assert.equal(validPublicOrigin(request("https://other.example"), production, config), false);
  assert.equal(validPublicOrigin(request(), { ...production, PORTFOLIO_AI_PUBLIC_ENABLED: "0" }, config), false);
});

test("external services fail closed for previews and unexpected deployment labels", () => {
  const selfHosted = { NODE_ENV: "production", PORTFOLIO_AI_DEPLOYMENT: "production" };
  assert.equal(productionServicesAllowed(selfHosted), true);
  assert.equal(productionServicesAllowed({ NODE_ENV: "production" }), false);
  assert.equal(nativeServicesAllowed(request(), { ...selfHosted, ...env }), false);
  assert.equal(productionServicesAllowed({ ...selfHosted, VERCEL: "1" }), false);
  assert.equal(productionServicesAllowed({ ...selfHosted, VERCEL_TARGET_ENV: "staging" }), false);
  assert.equal(productionServicesAllowed({ ...env, VERCEL_ENV: "production" }), true);
  assert.equal(productionServicesAllowed({ ...env, VERCEL_ENV: "production", VERCEL_TARGET_ENV: "staging" }), false);
});

test("shared model quota is optional and a partial legacy Supabase configuration retains the opt-in", () => {
  const env = { PORTFOLIO_AI_QUOTA_SUPABASE_URL: "https://fixture.supabase.co" };
  assert.equal(modelQuotaBackend({}), "local");
  assert.equal(modelQuotaBackend(env), "supabase");
  assert.equal(modelQuotaBackend({ PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY: "sb_secret_fixture" }), "supabase");
  assert.equal(modelQuotaBackend({ PORTFOLIO_AI_QUOTA_BACKEND: "supabase" }), "supabase");
  assert.equal(modelQuotaBackend({ PORTFOLIO_AI_QUOTA_BACKEND: "vercel" }), "vercel");
  assert.equal(modelQuotaBackend({ ...env, PORTFOLIO_AI_QUOTA_BACKEND: "local" }), "local");
  assert.equal(modelQuotaBackend({ ...env, PORTFOLIO_AI_QUOTA_BACKEND: "unknown" }), "invalid");
});

test("Hosted preserves dedicated PostgreSQL quota opt-in, rejecting conflicting database settings", () => {
  const postgres = { PORTFOLIO_HOSTED_QUOTA_DATABASE_URL: "postgres://example" };
  const supabase = { PORTFOLIO_AI_QUOTA_SUPABASE_URL: "https://fixture.supabase.co" };
  assert.equal(hostedModelQuotaBackend({}), "local");
  assert.equal(hostedModelQuotaBackend(postgres), "postgres");
  assert.equal(hostedModelQuotaBackend({ PORTFOLIO_HOSTED_QUOTA_DATABASE_URL: "" }), "postgres");
  assert.equal(hostedModelQuotaBackend({ PORTFOLIO_AI_QUOTA_BACKEND: "postgres" }), "postgres");
  assert.equal(hostedModelQuotaBackend(supabase), "supabase");
  assert.equal(hostedModelQuotaBackend({ ...postgres, ...supabase }), "invalid");
  assert.equal(hostedModelQuotaBackend({ ...postgres, ...supabase, PORTFOLIO_AI_QUOTA_BACKEND: "supabase" }), "invalid");
  assert.equal(hostedModelQuotaBackend({ ...supabase, PORTFOLIO_AI_QUOTA_BACKEND: "postgres" }), "invalid");
  assert.equal(hostedModelQuotaBackend({ ...postgres, ...supabase, PORTFOLIO_AI_QUOTA_BACKEND: "local" }), "local");
  assert.equal(hostedModelQuotaBackend({ ...postgres, PORTFOLIO_AI_QUOTA_BACKEND: "vercel" }), "vercel");
  assert.equal(modelQuotaBackend(postgres), "local", "The dedicated PostgreSQL backend is Hosted-only");
});

test("basic BYOK limits model starts and simultaneous work within each process", () => {
  let time = 0;
  const enter = createModelRequestLimiter(() => time);
  const releaseFirst = enter();
  const releaseSecond = enter();
  assert.ok(releaseFirst && releaseSecond);
  assert.equal(enter(), null);
  releaseFirst();
  releaseFirst();
  for (let remaining = 3; remaining > 0; remaining--) {
    const release = enter();
    assert.ok(release);
    assert.equal(enter(), null);
    release();
  }
  releaseSecond();
  assert.equal(enter(), null);
  time += 60_000;
  assert.ok(enter());
});
