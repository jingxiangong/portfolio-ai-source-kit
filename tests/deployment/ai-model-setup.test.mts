import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { installWorkflow, quotaSql } from "../../scripts/setup-ai-model.mjs";
import { readWorkflowTemplate } from "../../scripts/ai-model-workflow.mjs";

const workflowPath = ".github/workflows/deploy-portfolio-ai-advanced.yml";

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
