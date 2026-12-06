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

test("Hosted build refuses provider keys in its environment or Next dotenv files", async t => {
  const directory = await mkdtemp(join(tmpdir(), "portfolio-hosted-build-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const buildsWithSecret = { message: /Keep model API keys out of the Hosted build/u };
  await assert.rejects(assertHostedModelBuildEnvironment({ NEXT_PUBLIC_OPENAI_API_KEY: "fixture" }, directory), buildsWithSecret);
  await assert.rejects(assertHostedModelBuildEnvironment({ QWEN_API_KEY: "fixture" }, directory), buildsWithSecret);
  await assert.rejects(assertHostedModelBuildEnvironment({ PORTFOLIO_HOSTED_QUOTA_DATABASE_URL: "fixture" }, directory), buildsWithSecret);
  for (const name of [".env", ".env.local", ".env.production", ".env.production.local"]) {
    const path = join(directory, name);
    await writeFile(path, "OPENAI_API_KEY=fixture\n");
    await assert.rejects(assertHostedModelBuildEnvironment({}, directory), buildsWithSecret);
    await writeFile(path, "OPENAI_API_KEY=\n");
  }
  await assertHostedModelBuildEnvironment({}, directory);
});
