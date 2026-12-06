import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { deployVercelModel } from "../../scripts/ai-model-vercel.mjs";

test("Vercel BYOK uses the linked project and passes the key only in runtime env", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "portfolio-ai-vercel-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const messages: string[] = [];
  const secret = "fixture-only";
  const dependencies = {
    cwd,
    env: { VERCEL_PROJECT_ID: "prj_wrong", PORTFOLIO_SITE_ORIGIN: "https://portfolio.example",
      OPENAI_API_KEY: "old-fixture", qwen_api_key: "other-fixture", PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY: "unused-fixture",
      PORTFOLIO_HOSTED_QUOTA_DATABASE_URL: "unused-database-fixture" },
    command: async () => ["vercel"],
    prompt: async ({ provider }) => ({ provider, keyName: "OPENAI_API_KEY", apiKey: secret }),
    run: async (executable, args, options) => {
      assert.equal(executable, "vercel");
      assert.deepEqual(args, ["deploy", "--yes", "--prod", "--skip-domain", "--archive=tgz",
        "--env", "PORTFOLIO_HOSTED_MODEL", "--env", "PORTFOLIO_AI_PROVIDER", "--env", "OPENAI_API_KEY"]);
      assert.equal(options.cwd, cwd);
      assert.equal(options.env.VERCEL_PROJECT_ID, "prj_assistant");
      assert.equal(options.env.VERCEL_ORG_ID, "team_assistant");
      assert.equal(options.env.PORTFOLIO_HOSTED_MODEL, "1");
      assert.equal(options.env.PORTFOLIO_AI_PROVIDER, "openai");
      assert.equal(options.env.OPENAI_API_KEY, secret);
      assert.equal(options.env.qwen_api_key, undefined);
      assert.equal(options.env.PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY, undefined);
      assert.equal(options.env.PORTFOLIO_HOSTED_QUOTA_DATABASE_URL, undefined);
      return { stdout: `${secret}\nhttps://assistant.vercel.app\n` };
    },
    log: (line: string) => messages.push(line),
  };
  await assert.rejects(deployVercelModel({ provider: "openai" }, {
    ...dependencies, prompt: async () => assert.fail("The deploy target must be checked before accepting a key"),
  }), /vercel link/u);
  await mkdir(join(cwd, ".vercel"));
  await writeFile(join(cwd, ".vercel/project.json"), JSON.stringify({ projectId: "prj_assistant", orgId: "team_assistant" }));
  await deployVercelModel({ provider: "openai" }, dependencies);
  assert.match(messages.join("\n"), /https:\/\/assistant.vercel.app\/setup\/ai-answers/u);
  assert.doesNotMatch(messages.join("\n"), /fixture-only/u);
  await assert.rejects(deployVercelModel({ provider: "openai" }, {
    ...dependencies, run: async () => { throw new Error(secret); },
  }), { message: /^Vercel did not complete the deployment\./u });
  await assert.rejects(deployVercelModel({ provider: "openai", portfolioUrl: "http://portfolio.example" }, {
    ...dependencies,
    prompt: async () => assert.fail("Validate the public origin before asking for a key"),
  }), /public HTTPS address/u);
  await deployVercelModel({ off: true, portfolioUrl: "https://new-portfolio.example/" }, {
    ...dependencies,
    prompt: async () => assert.fail("An excerpts-only candidate needs no key"),
    run: async (_executable, args, options) => {
      assert.deepEqual(args, ["deploy", "--yes", "--prod", "--skip-domain", "--archive=tgz",
        "--build-env", "PORTFOLIO_SITE_ORIGIN", "--env", "PORTFOLIO_HOSTED_MODEL", "--env", "PORTFOLIO_SITE_ORIGIN"]);
      assert.deepEqual(options.env, {
        PORTFOLIO_SITE_ORIGIN: "https://new-portfolio.example",
        VERCEL_PROJECT_ID: "prj_assistant", VERCEL_ORG_ID: "team_assistant", PORTFOLIO_HOSTED_MODEL: "0",
      });
      return { stdout: "https://assistant.vercel.app" };
    },
  });
});
