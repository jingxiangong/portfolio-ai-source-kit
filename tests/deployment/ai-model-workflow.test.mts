import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { classifyWorkflow, inspectWorkflow, readWorkflowTemplate, syncWorkflow, workflowFilename, workflowPath } from "../../scripts/ai-model-workflow.mjs";

async function checkout(t: TestContext) {
  const path = await mkdtemp(join(tmpdir(), "portfolio-ai-workflow-setup-"));
  t.after(() => rm(path, { recursive: true, force: true }));
  await mkdir(join(path, ".git"));
  return path;
}

test("Workflow inspection is read-only and concurrent installs produce one exact file", async (t) => {
  const root = await checkout(t);
  assert.equal(await inspectWorkflow(root), "missing");
  await assert.rejects(stat(join(root, ".github")), { code: "ENOENT" });

  const outcomes = await Promise.all([syncWorkflow(root), syncWorkflow(root)]);
  assert.deepEqual(outcomes.sort(), ["current", "installed"]);
  assert.equal(await inspectWorkflow(root), "current");
  assert.equal(await readFile(join(root, workflowPath), "utf8"), await readWorkflowTemplate());
  assert.deepEqual(await readdir(join(root, ".github", "workflows")), [workflowFilename]);
});

test("Workflow matching accepts line endings and rejects custom content without showing it", async (t) => {
  const root = await checkout(t);
  const template = await readWorkflowTemplate();
  assert.equal(await classifyWorkflow(template.replace(/\r?\n/g, "\r\n")), "current");
  assert.equal(await syncWorkflow(root), "installed");
  const differentPin = template.replace(/BUNDLED_SOURCE_REVISION: '([a-f0-9]{40})'/u, (_match, pin: string) =>
    `BUNDLED_SOURCE_REVISION: '${pin.startsWith("a") ? "b".repeat(40) : "a".repeat(40)}'`);
  assert.notEqual(differentPin, template);
  assert.equal(await classifyWorkflow(differentPin), "custom");

  const customization = `${template}\n# private fixture sentinel\n`;
  const target = join(root, workflowPath);
  await writeFile(target, customization);
  assert.equal(await classifyWorkflow(customization), "custom");
  assert.equal(await inspectWorkflow(root), "custom");
  await assert.rejects(syncWorkflow(root, { upgrade: true }), (error: Error) => {
    assert.match(error.message, /Compare it with the Kit template/u);
    assert.doesNotMatch(error.message, /private fixture sentinel/u);
    return true;
  });
  assert.equal(await readFile(target, "utf8"), customization);
});

for (const [version, revision] of [
  ["v1.2.10", "197c71ff97b65bb7924c3630c0f6be8718e1ed6a"],
  ["v1.2.11", "b17262b5ed276c7487336cdc3be0c14fe8410d31"],
]) {
  test(`A stock ${version} workflow upgrades only with the upgrade option`, async (t) => {
    const root = await checkout(t);
    const template = await readWorkflowTemplate();
    // These releases used the same workflow body with their own revisions expanded into the ZIP.
    const previousTemplate = template.replace(/BUNDLED_SOURCE_REVISION: '[a-f0-9]{40}'/u,
      `BUNDLED_SOURCE_REVISION: '${revision}'`);
    const target = join(root, workflowPath);
    await mkdir(join(root, ".github", "workflows"), { recursive: true });
    await writeFile(target, previousTemplate);

    assert.equal(await inspectWorkflow(root), "upgradeable");
    await assert.rejects(syncWorkflow(root), /Run the setup upgrade/u);
    assert.equal(await readFile(target, "utf8"), previousTemplate);
    assert.equal(await syncWorkflow(root, { upgrade: true }), "upgraded");
    assert.equal(await readFile(target, "utf8"), template);
  });
}

test("Workflow migration refuses a linked workflow file", async (t) => {
  const root = await checkout(t);
  await mkdir(join(root, ".github", "workflows"), { recursive: true });
  await mkdir(join(root, "custom"));
  const fixture = join(root, "custom", "unchanged.txt");
  await writeFile(fixture, "preserve this file");
  try {
    await symlink(join(root, "custom"), join(root, workflowPath), "junction");
  } catch (error) {
    if (process.platform !== "win32" || (error as NodeJS.ErrnoException).code !== "EPERM") throw error;
    t.skip("This Windows environment disallows junction creation");
    return;
  }
  assert.equal(await inspectWorkflow(root), "custom");
  await assert.rejects(syncWorkflow(root, { upgrade: true }), /A different file already exists/u);
  assert.equal(await readFile(fixture, "utf8"), "preserve this file");
});
