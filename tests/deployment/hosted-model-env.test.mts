import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  assertHostedModelBuildEnvironment, hostedModelEnvFile, loadHostedModelEnvironment,
} from "../../lib/hosted/model-env.mjs";

test("Hosted BYOK keeps saved model settings outside build dotenv and Vercel runtime", async t => {
  const directory = await mkdtemp(join(tmpdir(), "portfolio-hosted-model-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const saved = join(directory, hostedModelEnvFile);
  await writeFile(saved, "PORTFOLIO_HOSTED_MODEL=1\nPORTFOLIO_AI_PROVIDER=openai\nOPENAI_API_KEY=runtime-fixture\nPORTFOLIO_HOSTED_QUESTION_LOG=1\n");
  await assertHostedModelBuildEnvironment({}, directory);
  assert.deepEqual(await loadHostedModelEnvironment({}, directory), {
    PORTFOLIO_HOSTED_MODEL: "1", PORTFOLIO_AI_PROVIDER: "openai", OPENAI_API_KEY: "runtime-fixture",
  });
  const forcedOff = { PORTFOLIO_HOSTED_MODEL: "0" };
  assert.equal(await loadHostedModelEnvironment(forcedOff, directory), forcedOff);
  const vercel = { VERCEL_ENV: "production", PORTFOLIO_HOSTED_MODEL: "0" };
  assert.equal(await loadHostedModelEnvironment(vercel, directory), vercel);
  await writeFile(saved, "PORTFOLIO_HOSTED_MODEL=0\n");
  assert.equal((await loadHostedModelEnvironment({ PORTFOLIO_HOSTED_MODEL: "1" }, directory)).PORTFOLIO_HOSTED_MODEL, "0");
});

test("Hosted build refuses runtime credentials in its environment or Next dotenv files", async t => {
  const directory = await mkdtemp(join(tmpdir(), "portfolio-hosted-build-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const buildsWithSecret = { message: /Keep model API keys out of the Hosted build/u };
  for (const name of [
    "OPENAI_API_KEY", "QWEN_API_KEY", "AI_GATEWAY_API_KEY", "DASHSCOPE_API_KEY",
    "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "PORTFOLIO_AI_ACCESS_TOKEN",
    "PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY", "PORTFOLIO_AI_ANALYTICS_SUPABASE_SECRET_KEY",
    "PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_SECRET_KEY", "PORTFOLIO_HOSTED_QUOTA_DATABASE_URL",
  ]) {
    await assert.rejects(assertHostedModelBuildEnvironment({ [name]: "fixture" }, directory), buildsWithSecret);
    await assert.rejects(assertHostedModelBuildEnvironment({ ["NEXT_PUBLIC_" + name]: "fixture" }, directory), buildsWithSecret);
  }
  for (const name of [".env", ".env.local", ".env.production", ".env.production.local"]) {
    const path = join(directory, name);
    await writeFile(path, "next_public_portfolio_hosted_question_log_supabase_secret_key=fixture\n");
    await assert.rejects(assertHostedModelBuildEnvironment({}, directory), buildsWithSecret);
    await writeFile(path, "PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_SECRET_KEY=\n");
  }
  await assertHostedModelBuildEnvironment({ PORTFOLIO_AI_PROVIDER: "openai", PORTFOLIO_SITE_ORIGIN: "https://portfolio.example" }, directory);
});
