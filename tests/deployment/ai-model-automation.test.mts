import assert from "node:assert/strict";
import { test } from "node:test";
import { configNames, maintenanceSettings, planConfiguration, stageConfiguration } from "../../scripts/ai-model-config.mjs";
import { githubFor, readStageResult, stageRun, verifyRun } from "../../scripts/ai-model-github.mjs";
import { workflowPath } from "../../scripts/ai-model-workflow.mjs";
import { quotaSql } from "../../scripts/setup-ai-model.mjs";

const target = {
  repository: "owner/portfolio", defaultBranch: "main", assistantOrgId: "team_Assistant",
  assistantProjectId: "prj_Assistant", portfolioProjectId: "prj_Portfolio", portfolioOrigin: "https://portfolio.example",
};
const saved = {
  ASSISTANT_VERCEL_ORG_ID: target.assistantOrgId, ASSISTANT_VERCEL_PROJECT_ID: target.assistantProjectId,
  PORTFOLIO_SITE_ORIGIN: target.portfolioOrigin, PORTFOLIO_AI_QUOTA_SUPABASE_URL: "https://quota.supabase.co",
  PORTFOLIO_AI_AUTO_PROMOTE: "0", PORTFOLIO_HOSTED_MODEL: "1",
};
const keyNames = ["VERCEL_TOKEN", "QWEN_API_KEY", "PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY"];
const state = (vars: Record<string, string> = {}, names = keyNames, inherited: Record<string, string> = {}) => ({
  local: new Map(Object.entries(vars)), effective: new Map(Object.entries({ ...inherited, ...vars })), secrets: new Set(names),
});

test("Quota inspection is read-only and upgrade uses the data-preserving migrations", async () => {
  const inspect = await quotaSql("inspect");
  assert.match(inspect, /'fresh'[\s\S]*'current'[\s\S]*'legacy'[\s\S]*'mixed_or_incomplete'/u);
  assert.doesNotMatch(inspect, /\b(?:create|alter|insert|update|delete|drop)\b/iu);
  const upgrade = await quotaSql("upgrade");
  assert.match(upgrade, /202611290001[\s\S]*202611300001/u);
  assert.doesNotMatch(upgrade, /202611100001|create table|drop table/iu);
  assert.equal(upgrade.match(/^(begin|commit);$/gmu)?.length, 2);
});

test("The Qwen plan pauses promotion before any changes and opts in last", () => {
  const plan = planConfiguration(target, state({}, [], { PORTFOLIO_AI_AUTO_PROMOTE: "1" }),
    { quotaProject: "https://quota.supabase.co/", model: "on" });
  assert.deepEqual(plan.issues, []);
  assert.deepEqual(plan.missingSecrets, keyNames);
  assert.deepEqual(plan.changes.map(({ name }) => name), [
    "PORTFOLIO_AI_AUTO_PROMOTE", "ASSISTANT_VERCEL_ORG_ID", "ASSISTANT_VERCEL_PROJECT_ID",
    "PORTFOLIO_SITE_ORIGIN", "PORTFOLIO_AI_QUOTA_SUPABASE_URL", "PORTFOLIO_HOSTED_MODEL",
  ]);
  assert.equal(plan.changes[0].value, "0");
  assert.equal(plan.changes.at(-1)?.value, "1");
  assert.deepEqual(planConfiguration(target, state(saved), { model: "on" }).changes, []);
  const disabled = planConfiguration(target, state({}, []), { quotaProject: "https://quota.supabase.co" });
  assert.equal(disabled.changes.at(-1)?.value, "0");
  assert.equal(disabled.modelEnabled, false);
});

test("Setup checks target conflicts, authorization to promote and custom budget requirements", () => {
  assert.deepEqual(stageConfiguration(target, state(saved)), []);
  assert.match(stageConfiguration({ ...target, assistantProjectId: "prj_Different" }, state(saved)).join(" "), /differs from the selected assistant/);
  assert.match(stageConfiguration(target, state({ ...saved, ASSISTANT_VERCEL_PROJECT_ID: target.portfolioProjectId })).join(" "), /belongs to the portfolio/);
  assert.match(stageConfiguration(target, state({ ...saved, PORTFOLIO_AI_AUTO_PROMOTE: "1" })).join(" "), /Pause automatic promotion/);
  assert.match(planConfiguration(target, state({ ...saved, PORTFOLIO_SITE_ORIGIN: "https://different.example" })).issues.join(" "), /already points somewhere else/);
  assert.match(stageConfiguration(target, state({ ...saved, PORTFOLIO_AI_DAILY_BUDGET_USD: "0.001" })).join(" "), /must cover one reservation/);
  const custom = maintenanceSettings(["PORTFOLIO_AI_PROVIDER=openai", "PORTFOLIO_AI_QUOTA_PER_DAY=8"]);
  const advanced = planConfiguration(target, state(saved), { maintenance: custom });
  assert.deepEqual(advanced.missingSecrets, ["OPENAI_API_KEY"]);
  assert.match(advanced.issues.join(" "), /PORTFOLIO_AI_INPUT_USD_PER_MILLION/);
  assert.throws(() => maintenanceSettings(["QWEN_API_KEY=never-print-this"]), error => !String(error).includes("never-print-this"));
  assert.throws(() => maintenanceSettings(["QWEN_BASE_URL=https://key@custom.example/compatible-mode/v1"]), /QWEN_BASE_URL/);
  assert.throws(() => maintenanceSettings(["PORTFOLIO_AI_AUTO_PROMOTE=1"]), /supported model variable/);
});

test("GitHub reads only secret names and refuses a conflicting write", async () => {
  const calls: string[][] = [];
  const client = githubFor(target, async (args: string[]) => {
    calls.push(args);
    const path = args[3].split("?")[0];
    if (path.endsWith("/organization-variables")) return '["PORTFOLIO_AI_AUTO_PROMOTE","1"]\n';
    if (path.endsWith("/variables")) return '["PORTFOLIO_AI_AUTO_PROMOTE","0"]\n';
    if (path.endsWith("/organization-secrets")) return '"QWEN_API_KEY"\n';
    if (path.endsWith("/secrets")) return '"VERCEL_TOKEN"\n';
    if (path.endsWith("/runs")) return '{"total_count":0}';
    if (path.endsWith("/PORTFOLIO_AI_TIMING")) return '{"value":"1"}';
    if (path.includes("workflows/")) return JSON.stringify({ id: 7, path: workflowPath, state: "active" });
    return '{"type":"Organization","archived":false,"disabled":false}';
  });
  const result = await client.settings(configNames);
  assert.equal(result.effective.get("PORTFOLIO_AI_AUTO_PROMOTE"), "0");
  assert.deepEqual([...result.secrets], ["VERCEL_TOKEN", "QWEN_API_KEY"]);
  assert.ok(calls.filter(args => /secrets\?/u.test(args[3])).every(args =>
    args[3].endsWith("?per_page=30") && args.at(-1) === ".secrets[] | .name | @json"));
  await assert.rejects(client.writeVariables([{ name: "PORTFOLIO_AI_TIMING", value: "0", previous: undefined }], result.registered),
    /Could not save PORTFOLIO_AI_TIMING/);
  assert.ok(calls.every(args => !args.includes("--method")));
});

test("GitHub creates with POST and PATCHes only a reviewed existing value", async () => {
  const calls: string[][] = [];
  const client = githubFor(target, async (args: string[]) => {
    calls.push(args);
    if (args.includes("--method")) return "";
    if (args[3].endsWith("/PORTFOLIO_AI_TIMING")) return '{"value":"1"}';
    throw Object.assign(new Error("fixture"), { status: 404 });
  });
  await client.writeVariables([
    { name: "PORTFOLIO_AI_AUTO_PROMOTE", value: "0", previous: undefined },
    { name: "PORTFOLIO_AI_TIMING", value: "0", previous: "1" },
  ], undefined);
  assert.deepEqual(calls.filter(args => args.includes("--method")).map(args => args.slice(4)), [
    ["--method", "POST", "-f", "name=PORTFOLIO_AI_AUTO_PROMOTE", "-f", "value=0"],
    ["--method", "PATCH", "-f", "value=0"],
  ]);
});

const sha = "a".repeat(40);
const registered = { id: 7, path: workflowPath, state: "active" };
const manualRun = {
  id: 12, run_attempt: 1, event: "workflow_dispatch", head_sha: sha, head_branch: "main", workflow_id: registered.id,
  repository: { full_name: target.repository }, head_repository: { full_name: target.repository }, status: "completed", conclusion: "success",
};
const verifiedLog = [
  "deploy\tCheck staged assistant\t2026-11-01T00:00:00.000000Z PORTFOLIO_AI_STAGED_URL=https://candidate.vercel.app",
  "deploy\tCheck staged assistant\t2026-11-01T00:00:01.000000Z PORTFOLIO_AI_STAGED_DEPLOYMENT_ID=dpl_Fixture",
].join("\n");

test("Verification accepts only unique output from the reviewed manual deployment job", async () => {
  assert.match(readStageResult(verifiedLog.replaceAll("Check staged assistant", "Install Vercel CLI"), true).issue!, /unambiguous/);
  assert.match(readStageResult(verifiedLog + "\n" + verifiedLog, true).issue!, /unambiguous/);
  const failedLog = "deploy\tCheck quota connection\t2026-11-01T00:00:00Z ##[error][PORTFOLIO_AI_QUOTA_SCHEMA] raw-untrusted";
  const diagnosis = readStageResult(failedLog, false).issue;
  assert.match(diagnosis!, /Inspect the Supabase quota schema/);
  assert.doesNotMatch(diagnosis!, /raw-untrusted/);
  const frameworkError = "deploy\tCheck Vercel assistant project\t2026-11-01T00:00:00Z ##[error][PORTFOLIO_AI_FRAMEWORK] remote response";
  assert.match(readStageResult(frameworkError, false).issue!, /Framework Preset to Next\.js/);
  const missingToken = "deploy\tCheck Vercel assistant project\t2026-11-01T00:00:00Z ##[error][PORTFOLIO_AI_INPUT] Add VERCEL_TOKEN. raw-untrusted";
  assert.equal(readStageResult(missingToken, false).issue, "Add or update VERCEL_TOKEN in GitHub Actions Secrets, then rerun check.");
  assert.doesNotMatch(readStageResult(missingToken.replace("VERCEL_TOKEN", "UNTRUSTED_VALUE"), false).issue!, /UNTRUSTED_VALUE|raw-untrusted/);
  const client = { readRun: async () => manualRun, readWorkflow: async () => "current", logs: async () => verifiedLog };
  assert.deepEqual(await verifyRun(target, client, registered, 12), {
    runUrl: "https://github.com/owner/portfolio/actions/runs/12", url: "https://candidate.vercel.app/setup", deploymentId: "dpl_Fixture",
  });
  await assert.rejects(verifyRun(target, { ...client, readRun: async () => ({ ...manualRun, event: "repository_dispatch" }) },
    registered, 12), /did not match the reviewed workflow/);
});

test("An explicit staging request uses the current workflow and watches exactly its own run", async () => {
  let request = "";
  const client = {
    assertIdle: async () => {},
    snapshot: async () => ({ sha, workflow: "current" }),
    dispatch: async (id: string) => { request = id; },
    findRuns: async () => ({ workflow_runs: [
      { ...manualRun, id: 99, display_title: "Different manual run" },
      { ...manualRun, display_title: "Portfolio AI setup " + request },
    ] }),
    readRun: async (id: number) => { assert.equal(id, 12); return manualRun; },
    logs: async () => verifiedLog,
  };
  await assert.rejects(stageRun(target, { ...client, snapshot: async () => ({ sha, workflow: "custom" }) }, registered),
    /reviewed deployment workflow/);
  assert.equal(request, "");
  assert.equal((await stageRun(target, client, registered)).deploymentId, "dpl_Fixture");
  assert.match(request, /^[a-f0-9]{24}$/);
});
