import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { hostedModelEnvFile } from "../lib/hosted/model-env.mjs";
import { autoPromoteFlag, configNames, maintenanceSettings, modelFlag, planConfiguration, stageConfiguration } from "./ai-model-config.mjs";
import { githubFor, queryGitHub, setupRunLink, stageRun, verifyRun } from "./ai-model-github.mjs";
import { saveLocalModel } from "./ai-model-local.mjs";
import { discoverTargets, localCheckoutRoot, validRepository } from "./ai-model-targets.mjs";
import { inspectWorkflow, syncWorkflow, workflowPath } from "./ai-model-workflow.mjs";

export { installWorkflow } from "./ai-model-workflow.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const quotaMigrations = [
  "202611100001_portfolio_ai_analytics.sql",
  "202611290001_portfolio_ai_quota_grants.sql",
  "202611300001_portfolio_ai_analytics_rename.sql",
];
const targets = ["repo", "assistant-dir", "assistant-url", "portfolio-url", "vercel-team", "vercel-project"];
const configuration = ["quota-url", "model", "set", "pause"];
const options = Object.fromEntries([
  ...[...targets, "quota-url", "model", "run"].map(name => [name, { type: "string" }]),
  ["set", { type: "string", multiple: true }],
  ...["apply", "upgrade", "pause"].map(name => [name, { type: "boolean" }]),
]);
const accepted = {
  plan: [...targets, ...configuration],
  configure: [...targets, ...configuration, "apply"],
  install: ["upgrade"],
  check: targets,
  stage: targets,
  verify: [...targets, "run"],
};

const usage = [
  "Usage: node scripts/setup-ai-model.mjs [command] [portfolio-folder] [options]",
  "",
  `  local         Select Qwen or OpenAI and save your key to ${hostedModelEnvFile} (default).`,
  "                Options: --provider qwen|openai|custom, --off, --native to use a native app's .env.local.",
  "  vercel        Create a candidate in a linked Vercel project before switching its live domain.",
  "                Options: --provider qwen|openai|custom, --off, --portfolio-url HTTPS_ORIGIN.",
  "                Custom Provider is available for Hosted setup only.",
  "",
  "Use these commands for optional GitHub Actions deployment and shared quota.",
  "  plan          Identify the target and preview model settings and missing secrets.",
  "  install       Add the workflow locally. --upgrade updates an exact known old template.",
  "  quota-sql     Print SQL for a new Supabase quota project. Modes: inspect, upgrade.",
  "  configure     Save the planned public settings with --apply. Changes pause auto-promotion.",
  "  check         Check the published workflow and its current settings and secret names.",
  "  stage         Start and verify an authorized staged GitHub Actions deployment.",
  "  verify        Read an existing stage result using --run RUN_ID.",
  "",
  "Target options: --repo owner/repo, --assistant-dir PATH, --assistant-url HTTPS_URL,",
  "  --portfolio-url HTTPS_ORIGIN, --vercel-team TEAM_ID, --vercel-project PROJECT_ID",
  "Configuration options: --quota-url HTTPS_URL, --model on|off, --pause,",
  "  --set NAME=value (one per model, quota, timing, or verified source revision setting)",
  "A GitHub repository can also be supplied as owner/repo for the existing check command.",
  "For the GitHub Actions workflow, enter and rotate keys in GitHub Actions Secrets.",
].join("\n");

const quotaInspection = [
  "-- Inspect Portfolio AI quota objects in the selected Supabase project. This query only reads schema metadata.",
  "with objects as (",
  "  select to_regclass('public.portfolio_ai_events') as events,",
  "    to_regclass('public.portfolio_ai_quota') as quota,",
  "    to_regprocedure('public.portfolio_ai_reserve_quota(integer,integer,numeric,numeric)') as reserve,",
  "    to_regclass('public.vincent_ai_events') as old_events,",
  "    to_regclass('public.vincent_ai_quota') as old_quota,",
  "    to_regprocedure('public.vincent_ai_reserve_quota(integer,integer,numeric,numeric)') as old_reserve",
  ")",
  "select case",
  "  when num_nonnulls(events, quota, reserve, old_events, old_quota, old_reserve) = 0 then 'fresh'",
  "  when num_nonnulls(events, quota, reserve) = 3 and num_nonnulls(old_events, old_quota, old_reserve) = 0 then 'current'",
  "  when num_nonnulls(events, quota, reserve) = 0 and num_nonnulls(old_events, old_quota, old_reserve) = 3 then 'legacy'",
  "  else 'mixed_or_incomplete'",
  "end as portfolio_ai_quota_schema from objects;",
].join("\n") + "\n";

export async function quotaSql(mode = "fresh") {
  if (mode === "inspect") return quotaInspection;
  if (!["fresh", "upgrade"].includes(mode)) throw new Error("Use quota-sql, quota-sql inspect, or quota-sql upgrade.");
  const names = mode === "fresh" ? quotaMigrations : quotaMigrations.slice(1);
  const sections = await Promise.all(names.map(async filename => {
    const sql = await readFile(join(root, "supabase", "migrations", filename), "utf8");
    const lines = sql.replace(/\r\n/gu, "\n").trimEnd().split("\n");
    const begin = lines.indexOf("begin;");
    if (begin < 0 || lines.pop() !== "commit;") throw new Error("Could not bundle the transaction in " + filename + ".");
    lines.splice(begin, 1);
    return "-- " + filename + "\n" + lines.join("\n").trimEnd();
  }));
  const description = mode === "fresh" ? "Portfolio AI quota setup for a new Supabase project."
    : "Portfolio AI quota upgrade. Inspect the existing schema and coordinate the runtime cutover first.";
  return "-- " + description + "\nbegin;\n\n" + sections.join("\n\n") + "\n\ncommit;\n";
}

function argumentsFor(command, args) {
  if (!Object.hasOwn(accepted, command)) throw new Error(usage);
  let parsed;
  try { parsed = parseArgs({ args, options, allowPositionals: true }); }
  catch { throw new Error("Review the command and its options with --help. Supply secrets only in GitHub Actions."); }
  if (parsed.positionals.length > 1 || Object.keys(parsed.values).some(key => !accepted[command].includes(key))) {
    throw new Error("Review the options for this command with --help.");
  }
  const { values, positionals: [path] } = parsed;
  if (values.pause && (values.model !== undefined || values.set || values["quota-url"] !== undefined ||
      values["portfolio-url"] || values["assistant-dir"] || values["assistant-url"] || values["vercel-team"] || values["vercel-project"])) {
    throw new Error("Run --pause by itself to pause automatic promotion.");
  }
  if (command === "configure" && !values.apply) throw new Error("Run plan first. Use configure --apply to write those settings in GitHub.");
  if (command === "verify" && (!/^[1-9]\d{0,15}$/u.test(values.run ?? "") || !Number.isSafeInteger(Number(values.run)))) {
    throw new Error("Provide the GitHub Actions run number from its URL as --run RUN_ID.");
  }
  const remoteOnly = command === "check" && values.repo === undefined && validRepository(path);
  return {
    values,
    targetOptions: { cwd: remoteOnly ? undefined : path, repository: remoteOnly ? path : values.repo,
      assistantDirectory: values["assistant-dir"], assistantUrl: values["assistant-url"], portfolioOrigin: values["portfolio-url"],
      assistantOrgId: values["vercel-team"], assistantProjectId: values["vercel-project"] },
  };
}

function workflowInstruction(state) {
  if (state === "missing") return "Publish the reviewed workflow on the GitHub default branch.";
  if (state === "upgradeable") return "Update the old workflow locally with install --upgrade, then publish the reviewed file.";
  if (state !== "current") return "Review your custom workflow against the current Kit template before using automatic staging.";
}

function reportStage(result) {
  console.log("Workflow run: " + result.runUrl);
  if (result.pending) {
    console.log("The run is still active. Use verify --run with the ID in the URL to check it again.");
  } else if (result.issue) {
    console.error(result.issue);
  } else {
    console.log("Verified setup page: " + result.url);
    console.log("Vercel staged deployment: " + result.deploymentId);
    console.log("Test the expected answer mode and citations on this deployment before promoting it in Vercel.");
  }
  if (result.issue || result.pending) process.exitCode = 1;
}

export async function main([command, ...args]) {
  if (command === "--help" && !args.length) {
    console.log(usage);
    return;
  }
  if (command === "quota-sql" && args.length < 2) {
    process.stdout.write(await quotaSql(args[0]));
    return;
  }
  if (command === undefined || command === "local" || command === "vercel") {
    const vercel = command === "vercel";
    let parsed;
    try {
      parsed = parseArgs({ args, options: {
        provider: { type: "string" },
        off: { type: "boolean" },
        ...(vercel ? { stage: { type: "boolean" }, "portfolio-url": { type: "string" } } : { native: { type: "boolean" } }),
      }, allowPositionals: !vercel });
    } catch {
      throw new Error("Review the setup options with --help. Enter the key when prompted.");
    }
    const { values, positionals } = parsed;
    if (values.off && values.provider !== undefined) throw new Error("Omit --provider when using --off.");
    if (vercel) {
      const { deployVercelModel } = await import("./ai-model-vercel.mjs");
      await deployVercelModel({ provider: values.provider, off: values.off, portfolioUrl: values["portfolio-url"] });
      return;
    }
    if (positionals.length > 1) throw new Error("Provide a single server app directory to local.");
    const filename = values.native ? ".env.local" : hostedModelEnvFile;
    let name;
    try {
      name = await saveLocalModel(positionals[0] ?? process.cwd(), { provider: values.provider }, { native: values.native, off: values.off });
    } catch (error) {
      if (error.code === "EXDEV") throw new Error(`Also ignore ${filename}.* in .gitignore to keep setup's temporary file on the app drive.`);
      if (error.code) throw new Error(`Could not safely update ${filename}. Check that the app directory is writable.`);
      throw error;
    }
    if (values.off) {
      console.log(`AI generation is off in ${filename}. Restart the server to apply the settings.`);
      console.log("Stored keys are retained. Revoke retired keys at the provider and remove their saved values when no longer needed.");
    } else {
      console.log(`Saved ${name} settings to the server's ${filename}.`);
      console.log(values.native ? "Restart the native app server to apply the settings."
        : "For local chat, run npm run preview:chat -- --model after approving your portfolio sources.");
    }
    return;
  }
  const { values, targetOptions } = argumentsFor(command, args);
  if (command === "install") {
    const checkout = await localCheckoutRoot(targetOptions.cwd);
    if (!checkout) throw new Error("Run install in the local checkout of the portfolio Git repository.");
    const result = await syncWorkflow(checkout, { upgrade: values.upgrade });
    console.log(result === "current" ? workflowPath + " is already current." : "Review and publish " + workflowPath + " to the default branch.");
    return;
  }

  const target = await discoverTargets(targetOptions, { queryGitHub });
  console.log("GitHub: " + target.repository + " (" + target.defaultBranch + ")");
  for (const note of target.diagnostics) console.log(note);
  const client = githubFor(target);
  if (command === "verify") {
    const registered = await client.registration();
    if (registered?.path !== workflowPath) throw new Error("The assistant deployment workflow is not registered in GitHub Actions.");
    reportStage(await verifyRun(target, client, registered, Number(values.run)));
    return;
  }
  const pauseOnly = values.pause === true;
  const state = await client.settings(pauseOnly ? [autoPromoteFlag] : configNames, { includeSecrets: !pauseOnly });
  const registered = state.registered?.path === workflowPath ? state.registered : undefined;
  if (command === "plan" || command === "configure") {
    const plan = pauseOnly ? {
      changes: state.local.get(autoPromoteFlag) === "0" ? [] : [{
        name: autoPromoteFlag, value: "0", previous: state.local.get(autoPromoteFlag),
      }],
      issues: [], enableIssues: [], missingSecrets: [],
    } : planConfiguration(target, state, {
      quotaProject: values["quota-url"], model: values.model, maintenance: maintenanceSettings(values.set),
    });

    if (target.repoRoot && target.originRepository) {
      console.log("Local workflow: " + await inspectWorkflow(target.repoRoot));
    }
    if (plan.identity?.portfolio) console.log("Portfolio website: " + plan.identity.portfolio);
    if (plan.identity?.project) console.log("Vercel assistant project: " + plan.identity.project);
    if (plan.identity?.team) console.log("Vercel assistant scope: " + plan.identity.team);
    if (plan.identity?.quota) console.log("Supabase quota project: " + plan.identity.quota);
    if (plan.identity) console.log("AI-generated answers after applying: " + (plan.modelEnabled ? "enabled" : "disabled"));
    const snapshot = pauseOnly ? undefined : await client.snapshot();
    const instruction = snapshot && workflowInstruction(snapshot.workflow);
    if (instruction) console.log(instruction);
    for (const change of plan.changes) console.log("Will set Actions variable " + change.name + ".");
    if (!plan.changes.length) console.log("The selected settings are already saved.");
    const requiresSecrets = plan.modelEnabled && plan.missingSecrets.length;
    if (plan.missingSecrets.length) {
      console.log("Add these GitHub Actions secret names: " + plan.missingSecrets.join(", "));
      console.log("Enter their values directly at https://github.com/" + target.repository + "/settings/secrets/actions");
      console.log("If GitHub returns 404 for this private repository, sign into the browser with an account that can manage its Actions secrets.");
    }
    for (const issue of new Set([...plan.issues, ...plan.enableIssues])) console.log(issue);
    if (command === "plan") return;
    if (plan.issues.length || requiresSecrets) throw new Error("Resolve the listed settings before applying this plan.");
    if (plan.modelEnabled && snapshot?.workflow !== "current") throw new Error("Publish the current reviewed workflow before enabling or updating AI answers.");
    await client.writeVariables(plan.changes, registered, name => console.log("Saved " + name + "."));
    return;
  }

  const issues = stageConfiguration(target, state);
  const snapshot = await client.snapshot();
  const instruction = workflowInstruction(snapshot.workflow);
  if (instruction) issues.push(instruction);
  if (!registered || registered.state !== "active" || !Number.isSafeInteger(registered.id)) {
    issues.push("Enable the reviewed deployment workflow in GitHub Actions on the default branch.");
  }
  if (issues.length) {
    for (const issue of issues) console.error(issue);
    console.error("Actions and Secrets settings: https://github.com/" + target.repository + "/settings/secrets/actions");
    process.exitCode = 1;
    return;
  }
  if (command === "check") {
    console.log("The published workflow and GitHub settings are ready for a staged deployment.");
    console.log("AI-generated answers: " + (state.effective.get(modelFlag) === "1" ? "enabled" : "disabled"));
    console.log("Actions: " + setupRunLink(target.repository));
    return;
  }
  reportStage(await stageRun(target, client, registered, {
    onDispatch: (url, title) => console.log("Starting " + title + " in " + url),
    onRun: (_id, url) => console.log("Watching " + url),
  }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await main(process.argv.slice(2)); }
  catch (error) {
    // Never print raw request errors, CLI arguments, workspace paths or credentials.
    console.error(error.message);
    process.exitCode = 1;
  }
}
