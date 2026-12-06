import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { deployVercelModel } from "../../scripts/ai-model-vercel.mjs";

async function linkedProject(t: { after: (fn: () => Promise<void>) => void }) {
  const cwd = await mkdtemp(join(tmpdir(), "portfolio-ai-vercel-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await mkdir(join(cwd, ".vercel"));
  await writeFile(join(cwd, ".vercel/project.json"), JSON.stringify({ projectId: "prj_assistant", orgId: "team_assistant" }));
  return cwd;
}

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

test("Vercel setup refuses parent Node child-process diagnostics before prompting or deploying", async t => {
  const cwd = await linkedProject(t);
  const secret = "debug-test-canary";
  const moduleUrl = new URL("../../scripts/ai-model-vercel.mjs", import.meta.url).href;
  const script = `
    import { deployVercelModel } from ${JSON.stringify(moduleUrl)};
    try {
      await deployVercelModel({ provider: "openai" }, {
        cwd: process.cwd(), command: async () => ["fixture"], log: () => {},
        prompt: async () => {
          console.log("unexpected prompt");
          return { provider: "openai", apiKey: ${JSON.stringify(secret)} };
        },
        run: async () => { throw new Error("unexpected deploy"); },
      });
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  `;
  const result = spawnSync(process.execPath, ["--input-type=module", "--eval", script], {
    cwd, encoding: "utf8", windowsHide: true, env: { NODE_DEBUG: "child_*", SystemRoot: process.env.SystemRoot },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Disable Node child-process debug logging/u);
  assert.ok(!`${result.stdout}\n${result.stderr}`.includes(secret));
  assert.doesNotMatch(result.stdout, /unexpected prompt/u);
});

test("Vercel Custom forwards validated settings only as runtime variable names and isolates child diagnostics", async t => {
  const cwd = await linkedProject(t);
  const messages: string[] = [];
  const model = {
    provider: "custom", baseUrl: "https://models.example.com/v1/", modelId: "example/model-1", apiKey: "custom-test-canary",
  };
  const dependencies = {
    cwd,
    env: { NODE_OPTIONS: "fixture-preload", node_debug: "child_process", NODE_DEBUG_NATIVE: "fixture", NODE_PATH: "fixture",
      VERCEL_DEBUG: "fixture", DEBUG: "fixture", PORTFOLIO_AI_CUSTOM_BASE_URL: "stale-fixture",
      PORTFOLIO_AI_CUSTOM_API_KEY: "stale-fixture" },
    command: async () => ["vercel"],
    prompt: async () => model,
    run: async (_executable, args, options) => {
      assert.deepEqual(args, ["deploy", "--yes", "--prod", "--skip-domain", "--archive=tgz",
        "--env", "PORTFOLIO_HOSTED_MODEL", "--env", "PORTFOLIO_AI_PROVIDER", "--env", "PORTFOLIO_AI_CUSTOM_API_KEY",
        "--env", "PORTFOLIO_AI_CUSTOM_BASE_URL", "--env", "PORTFOLIO_AI_MODEL"]);
      assert.deepEqual(options.env, {
        VERCEL_PROJECT_ID: "prj_assistant", VERCEL_ORG_ID: "team_assistant", PORTFOLIO_HOSTED_MODEL: "1",
        PORTFOLIO_AI_PROVIDER: "custom", PORTFOLIO_AI_CUSTOM_API_KEY: model.apiKey,
        PORTFOLIO_AI_CUSTOM_BASE_URL: "https://models.example.com/v1", PORTFOLIO_AI_MODEL: model.modelId,
      });
      return { stdout: `${model.apiKey}\nhttps://assistant.vercel.app\n` };
    },
    log: (line: string) => messages.push(line),
  };
  await deployVercelModel({ provider: "custom" }, dependencies);
  assert.ok(!messages.join("\n").includes(model.apiKey));
  await assert.rejects(deployVercelModel({ provider: "custom" }, {
    ...dependencies,
    prompt: async () => ({ ...model, modelId: model.apiKey }),
    run: async () => assert.fail("Do not deploy a credential as a Model ID"),
  }), { message: "Enter a valid Model ID without credentials." });
});
