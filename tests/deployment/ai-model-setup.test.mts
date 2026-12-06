import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { hostedModelEnvFile } from "../../lib/hosted/model-env.mjs";
import { saveLocalModel } from "../../scripts/ai-model-local.mjs";
import { installWorkflow, quotaSql } from "../../scripts/setup-ai-model.mjs";
import { readWorkflowTemplate } from "../../scripts/ai-model-workflow.mjs";

const workflowPath = ".github/workflows/deploy-portfolio-ai-advanced.yml";
const installer = fileURLToPath(new URL("../../scripts/setup-ai-model.mjs", import.meta.url));

test("Local BYOK supports either provider and preserves settings outside the selected model", async (t) => {
  const target = await mkdtemp(join(tmpdir(), "portfolio-ai-byok-"));
  t.after(() => rm(target, { recursive: true, force: true }));
  await writeFile(join(target, "package.json"), "{}");
  const hostedPath = join(target, hostedModelEnvFile);
  const path = join(target, ".env.local");

  assert.equal(await saveLocalModel(target, { provider: "qwen", apiKey: "fixture-qwen" }), "Qwen");
  const first = parseEnv(await readFile(hostedPath, "utf8"));
  assert.deepEqual(first, {
    PORTFOLIO_HOSTED_MODEL: "1", PORTFOLIO_AI_PROVIDER: "qwen", QWEN_API_KEY: "fixture-qwen",
  });
  await assert.rejects(stat(path), { code: "ENOENT" });
  if (process.platform !== "win32") assert.equal((await stat(hostedPath)).mode & 0o777, 0o600);

  const other = 'PORTFOLIO_SITE_ORIGIN=https://portfolio.example\r\n'
    + 'CERT="line one\r\nOPENAI_API_KEY=certificate-content\r\nline three"\r\n';
  const old = ["PORTFOLIO_HOSTED_MODEL=0", "PORTFOLIO_AI_PROVIDER=qwen", "QWEN_API_KEY=fixture-qwen",
    'export OPENAI_API_KEY="old-fixture-key" # old setting', ""].join("\r\n");
  await writeFile(path, other + old);
  assert.equal(await saveLocalModel(target, { provider: "openai", apiKey: "fixture-openai" }, { native: true }), "OpenAI");
  const contents = await readFile(path, "utf8");
  assert.ok(contents.startsWith(other));
  assert.doesNotMatch(contents, /old-fixture-key|(?<!\r)\n/u);
  const updated = parseEnv(contents);
  assert.equal(updated.PORTFOLIO_HOSTED_MODEL, "0");
  assert.equal(updated.PORTFOLIO_AI_MODEL_ENABLED, "1");
  assert.equal(updated.PORTFOLIO_AI_PROVIDER, "openai");
  assert.equal(updated.OPENAI_API_KEY, "fixture-openai");
  assert.equal(updated.QWEN_API_KEY, "fixture-qwen");
  assert.deepEqual(parseEnv(await readFile(hostedPath, "utf8")), first);
});

test("Rerunning local BYOK replaces the selected key and --off disables its mode without a key prompt", async (t) => {
  const target = await mkdtemp(join(tmpdir(), "portfolio-ai-byok-lifecycle-"));
  t.after(() => rm(target, { recursive: true, force: true }));
  await writeFile(join(target, "package.json"), "{}");
  const nativeFile = ".env.local";
  const nativeContents = "PORTFOLIO_AI_MODEL_ENABLED=1\nOPENAI_API_KEY=native-fixture\n";
  await writeFile(join(target, nativeFile), nativeContents);
  const path = join(target, hostedModelEnvFile);
  await saveLocalModel(target, { provider: "openai", apiKey: "first-fixture" });
  await saveLocalModel(target, { provider: "openai", apiKey: "rotated-fixture" });
  const rotated = await readFile(path, "utf8");
  assert.doesNotMatch(rotated, /first-fixture/u);
  assert.equal(parseEnv(rotated).OPENAI_API_KEY, "rotated-fixture");
  const run = (...args: string[]) => spawnSync(process.execPath, [installer, "local", ...args], {
    cwd: target, encoding: "utf8", windowsHide: true,
  });
  const off = run("--off");
  assert.equal(off.status, 0, off.stderr);
  assert.match(off.stdout, /AI generation is off/u);
  assert.doesNotMatch(off.stdout, /rotated-fixture|native-fixture/u);
  assert.deepEqual(parseEnv(await readFile(path, "utf8")), {
    PORTFOLIO_HOSTED_MODEL: "0", PORTFOLIO_AI_PROVIDER: "openai", OPENAI_API_KEY: "rotated-fixture",
  });
  assert.equal(await readFile(join(target, nativeFile), "utf8"), nativeContents);
  assert.equal(run("--off", "--native").status, 0);
  assert.equal(parseEnv(await readFile(join(target, nativeFile), "utf8")).PORTFOLIO_AI_MODEL_ENABLED, "0");
  assert.equal(run("--off", "--provider", "openai").status, 1);
});

test("Local Custom saves only to the Hosted runtime file and rejects credentials as Model IDs", async t => {
  const target = await mkdtemp(join(tmpdir(), "portfolio-ai-byok-custom-"));
  t.after(() => rm(target, { recursive: true, force: true }));
  await writeFile(join(target, "package.json"), "{}");
  const filePath = join(target, hostedModelEnvFile);
  const model = { provider: "custom", baseUrl: "https://models.example.com/v1/", modelId: "example/model-1", apiKey: "custom-test-canary" };
  assert.equal(await saveLocalModel(target, model), "Custom");
  const saved = await readFile(filePath, "utf8");
  assert.deepEqual(parseEnv(saved), {
    PORTFOLIO_HOSTED_MODEL: "1", PORTFOLIO_AI_PROVIDER: "custom", PORTFOLIO_AI_CUSTOM_API_KEY: model.apiKey,
    PORTFOLIO_AI_CUSTOM_BASE_URL: "https://models.example.com/v1", PORTFOLIO_AI_MODEL: model.modelId,
  });
  await assert.rejects(saveLocalModel(target, model, { native: true }), /Hosted setup only/u);
  await assert.rejects(stat(join(target, ".env.local")), { code: "ENOENT" });
  await assert.rejects(saveLocalModel(target, { ...model, modelId: model.apiKey }), {
    message: "Enter a valid Model ID without credentials.",
  });
  await assert.rejects(saveLocalModel(target, { ...model, apiKey: "another-custom-canary", modelId: model.apiKey }), {
    message: "Enter a valid Model ID without credentials.",
  });
  assert.equal(await readFile(filePath, "utf8"), saved);
});

test("Local BYOK refuses to save a key to an unignored or tracked file", async (t) => {
  const target = await mkdtemp(join(tmpdir(), "portfolio-ai-byok-git-"));
  t.after(() => rm(target, { recursive: true, force: true }));
  const git = (...args: string[]) => spawnSync("git", args, { cwd: target, encoding: "utf8" });
  const init = git("init", "-q");
  if ((init.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") {
    t.skip("Git is unavailable");
    return;
  }
  assert.equal(init.status, 0, init.stderr);
  await writeFile(join(target, "package.json"), "{}");
  const path = join(target, hostedModelEnvFile);
  const model = { provider: "openai", apiKey: "fixture-openai" };
  await assert.rejects(saveLocalModel(target, model), /untracked.*\.gitignore/);
  await assert.rejects(stat(path), { code: "ENOENT" });

  await writeFile(join(target, ".gitignore"), `/${hostedModelEnvFile}\n`);
  await saveLocalModel(target, model);
  const saved = await readFile(path, "utf8");
  assert.equal(git("add", "-f", hostedModelEnvFile).status, 0);
  await assert.rejects(saveLocalModel(target, { ...model, apiKey: "another-fixture" }), /untracked.*\.gitignore/);
  assert.equal(await readFile(path, "utf8"), saved);
});

test("The AI model installer copies the exact workflow and preserves local edits", async (t) => {
  const target = await mkdtemp(join(tmpdir(), "portfolio ai setup "));
  t.after(() => rm(target, { recursive: true, force: true }));
  await assert.rejects(installWorkflow(target), /root of your portfolio Git repository/);
  await writeFile(join(target, ".git"), "gitdir: example-worktree\n");

  assert.equal(await installWorkflow(target), true);
  const workflowFile = join(target, workflowPath);
  const source = await readWorkflowTemplate();
  assert.match(source, /BUNDLED_SOURCE_REVISION: '[a-f0-9]{40}'/u);
  assert.equal(await readFile(workflowFile, "utf8"), source);
  await writeFile(workflowFile, source.replace(/\r?\n/g, "\r\n"));
  assert.equal(await installWorkflow(target), false);

  const custom = "# Keep this existing workflow\n";
  await writeFile(workflowFile, custom);
  await assert.rejects(installWorkflow(target), /different file already exists/);
  assert.equal(await readFile(workflowFile, "utf8"), custom);
});

test("The installer refuses a linked workflow directory", async (t) => {
  const target = await mkdtemp(join(tmpdir(), "portfolio-ai-link-"));
  t.after(() => rm(target, { recursive: true, force: true }));
  await mkdir(join(target, ".git"));
  await mkdir(join(target, "elsewhere"));
  try {
    await symlink(join(target, "elsewhere"), join(target, ".github"), "junction");
  } catch (error) {
    if (process.platform !== "win32" || (error as NodeJS.ErrnoException).code !== "EPERM") throw error;
    t.skip("This Windows environment disallows junction creation");
    return;
  }
  await assert.rejects(installWorkflow(target), /\.github to be a regular directory/);
});

test("Fresh-project quota SQL runs the three canonical migrations in one transaction", async () => {
  const sql = await quotaSql();
  assert.match(sql, /\nbegin;\n/u);
  assert.match(sql, /\ncommit;\n$/u);
  assert.equal(sql.match(/^(begin|commit);$/gmu)?.length, 2);
  assert.doesNotMatch(sql, /portfolio_ai_question_log/u);
  const names = [
    "202611100001_portfolio_ai_analytics.sql",
    "202611290001_portfolio_ai_quota_grants.sql",
    "202611300001_portfolio_ai_analytics_rename.sql",
  ];
  let position = 0;
  for (const filename of names) {
    const path = new URL(`../../supabase/migrations/${filename}`, import.meta.url);
    const original = (await readFile(path, "utf8")).replace(/\r\n/g, "\n");
    const statements = original.replace(/^(begin|commit);\n?/gmu, "").trimEnd();
    const section = sql.indexOf(`-- ${filename}\n${statements}`, position);
    assert.ok(section >= position, `Missing or changed migration: ${filename}`);
    position = section + statements.length;
  }
});
