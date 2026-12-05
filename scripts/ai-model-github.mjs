import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { configNames } from "./ai-model-config.mjs";
import { resolveSetupExecutable } from "./ai-model-targets.mjs";
import { classifyWorkflow, workflowFilename as workflow, workflowPath } from "./ai-model-workflow.mjs";

const exec = promisify(execFile);
const readyStep = "Check staged assistant";
const pausedVariable = "PORTFOLIO_AI_AUTO_PROMOTE";
const activeStatuses = ["requested", "queued", "in_progress", "waiting", "pending"];

class GitHubError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function gh(args) {
  const executable = await resolveSetupExecutable("gh");
  if (!executable) throw new Error("Install GitHub CLI, then sign in with gh auth login --hostname github.com.");
  try {
    const { stdout } = await exec(executable, args, {
      env: { ...process.env, GH_HOST: "github.com", GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1",
        NO_COLOR: "1", CLICOLOR_FORCE: "0", GH_DEBUG: "", DEBUG: "" },
      timeout: 45_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true,
    });
    return stdout;
  } catch (error) {
    if (error.code === "ENOENT") throw new Error("Install GitHub CLI, then sign in with gh auth login --hostname github.com.");
    const status = /HTTP (\d{3})\b/u.exec(error.stderr ?? "")?.[1];
    throw new GitHubError(
      status === "401" ? "Sign in to GitHub.com with gh auth login."
        : status === "403" ? "GitHub denied access. Check the signed-in account and its repository Actions permissions."
        : status === "404" ? "GitHub could not find this repository or Actions resource. Check the target and permissions."
        : "GitHub CLI could not complete the request. Check access and connectivity, then rerun the plan.",
      Number(status),
    );
  }
}

function parseJson(output) {
  try { return JSON.parse(output); }
  catch { throw new Error("GitHub CLI returned an unexpected response. Check your CLI version and sign-in."); }
}

export async function queryGitHub(args) {
  return parseJson(await gh(args));
}

export function githubFor(target, call = gh) {
  const repo = "repos/" + target.repository;
  const actions = repo + "/actions";
  const workflowApi = actions + "/workflows/" + workflow;
  const branch = encodeURIComponent(target.defaultBranch);
  const host = ["--hostname", "github.com"];

  async function api(path, flags = []) {
    const output = await call(["api", ...host, path, ...flags]);
    return output.trim() ? parseJson(output) : undefined;
  }

  async function optional(path) {
    try { return await api(path); }
    catch (error) { if (error.status !== 404) throw error; }
  }

  async function list(path, selector) {
    const output = await call(["api", ...host, path + "?per_page=30", "--paginate", "--jq", selector]);
    return output.split(/\r?\n/u).filter(Boolean).map(parseJson);
  }

  function registration() { return optional(workflowApi); }

  async function settings(names, { includeSecrets = true } = {}) {
    const owner = await api(repo, ["--jq", '{type:.owner.type, archived, disabled}']);
    if (owner.archived || owner.disabled) throw new Error("This GitHub repository is archived or disabled.");
    const filter = ".variables[] | select(.name as $name | " + JSON.stringify([...names]) +
      " | index($name)) | [.name,.value] | @json";
    const repositoryVariables = list(actions + "/variables", filter);
    const inherited = owner.type === "Organization" ? list(actions + "/organization-variables", filter) : [];
    const namesOnly = ".secrets[] | .name | @json";
    const secrets = includeSecrets ? list(actions + "/secrets", namesOnly) : [];
    const inheritedSecrets = includeSecrets && owner.type === "Organization" ? list(actions + "/organization-secrets", namesOnly).catch(error => {
      if (![403, 404].includes(error.status)) throw error;
      return [];
    }) : [];
    const [local, shared, secretNames, sharedSecretNames, registered] = await Promise.all([
      repositoryVariables, inherited, secrets, inheritedSecrets, registration(),
    ]);
    return { local: new Map(local), effective: new Map([...shared, ...local]),
      secrets: new Set([...secretNames, ...sharedSecretNames]), registered };
  }

  async function readWorkflow(ref) {
    const file = await optional(repo + "/contents/" + workflowPath + "?ref=" + encodeURIComponent(ref));
    if (!file) return "missing";
    if (file.type !== "file" || file.encoding !== "base64" || typeof file.content !== "string") return "custom";
    return classifyWorkflow(Buffer.from(file.content, "base64").toString("utf8"));
  }

  async function snapshot() {
    const current = await api(repo + "/git/ref/heads/" + branch);
    const sha = current.object?.sha;
    if (!/^[a-f0-9]{40}$/u.test(sha ?? "")) throw new Error("Could not resolve the GitHub default branch commit.");
    return { sha, workflow: await readWorkflow(sha) };
  }

  async function assertIdle(registered) {
    if (!registered) return;
    const runs = await Promise.all(activeStatuses.map(status => api(workflowApi + "/runs?per_page=1&status=" + status)));
    if (runs.some(result => result.total_count > 0)) {
      throw new Error("An assistant deployment is active. Let it finish in GitHub Actions before changing settings or starting another stage.");
    }
  }

  async function writeVariables(changes, registered, onWrite = () => {}) {
    if (!changes.length) return;
    await assertIdle(registered);
    for (const { name, value, previous } of changes) {
      try {
        const current = await optional(actions + "/variables/" + name);
        if (current?.value === value) continue;
        if (current?.value !== previous) throw new Error("setting changed");
        if (current) {
          await api(actions + "/variables/" + name, ["--method", "PATCH", "-f", "value=" + value]);
        } else {
          await api(actions + "/variables", ["--method", "POST", "-f", "name=" + name, "-f", "value=" + value]);
        }
      } catch {
        throw new Error("Could not save " + name + ". Review the current setting and repository permissions, then rerun the plan. Earlier settings may already be saved.");
      }
      onWrite(name);
      if (name === pausedVariable) await assertIdle(registered);
    }
  }

  async function dispatch(request) {
    await call(["workflow", "run", workflow, "--repo", "github.com/" + target.repository, "--ref", target.defaultBranch,
      "--raw-field", "setup_request=" + request]);
  }

  function findRuns() {
    return api(workflowApi + "/runs?per_page=50&event=workflow_dispatch&branch=" + branch);
  }

  function readRun(id) { return api(actions + "/runs/" + id); }

  async function logs(run) {
    const jobs = await api(actions + "/runs/" + run.id + "/attempts/" + run.run_attempt + "/jobs");
    if (jobs.total_count !== 1 || jobs.jobs[0]?.name !== "deploy" || !Number.isSafeInteger(jobs.jobs[0].id)) {
      throw new Error("The staging run did not report the expected deployment job.");
    }
    return call(["run", "view", "--repo", "github.com/" + target.repository,
      "--job", String(jobs.jobs[0].id), "--attempt", String(run.run_attempt), "--log"]);
  }

  return { settings, registration, snapshot, readWorkflow, assertIdle, writeVariables, dispatch, findRuns, readRun, logs };
}

export function setupRunLink(repository, runId) {
  return "https://github.com/" + repository + "/actions" + (runId ? "/runs/" + runId : "");
}

function checkedRun(target, run, registered, sha) {
  if (!Number.isSafeInteger(run?.id) || !Number.isSafeInteger(run.run_attempt) ||
      !/^[a-f0-9]{40}$/u.test(run.head_sha ?? "") || (sha && run.head_sha !== sha) ||
      run.workflow_id !== registered.id || run.event !== "workflow_dispatch" ||
      run.head_branch !== target.defaultBranch || run.repository?.full_name?.toLowerCase() !== target.repository.toLowerCase() ||
      run.head_repository?.full_name?.toLowerCase() !== target.repository.toLowerCase()) {
    throw new Error("The run did not match the reviewed workflow on the repository's default branch. Review it in GitHub Actions.");
  }
}

const remedies = {
  INPUT: "Review the named setting in the failed GitHub Actions step and rerun check.",
  SOURCE_REVISION: "Check the verified Source Kit commit in GitHub Actions Variables.",
  FRAMEWORK: "In the assistant's Vercel project, set Settings → Build and Deployment → Framework Preset to Next.js, then stage again.",
  VERCEL_DEPLOY: "Check the assistant project, Vercel token and deployment build summary.",
  STAGE_IDENTITY: "Check that the selected Vercel project is the separate assistant and that the Vercel token can inspect it.",
  QUOTA_KEY: "Update the quota server key in GitHub Actions Secrets and check that it belongs to the quota project.",
  QUOTA_SCHEMA: "Inspect the Supabase quota schema, apply the appropriate setup SQL, and allow PostgREST to reload it.",
  QUOTA_UNAVAILABLE: "Check Supabase project health and the configured API URL.",
  QUOTA_URL: "Check the quota project's HTTPS API URL in GitHub Actions Variables.",
  QUOTA_RESPONSE: "Review the quota schema and role permissions in the selected Supabase project.",
  STAGE_PROTECTION: "Check Vercel Deployment Protection and add the assistant's ASSISTANT_VERCEL_AUTOMATION_BYPASS_SECRET in GitHub Actions.",
  STAGE_SNAPSHOT: "Review the portfolio website, public source capture and Vercel build summary.",
  STAGE_CONFIGURATION: "Review the staged portfolio website, search mode and model configuration.",
  STAGE_UNAVAILABLE: "Check the staged deployment status in Vercel.",
};

const setupSecretNames = new Set([
  "VERCEL_TOKEN", "QWEN_API_KEY", "OPENAI_API_KEY", "AI_GATEWAY_API_KEY",
  "PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY", "PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_SECRET_KEY",
  "ASSISTANT_VERCEL_AUTOMATION_BYPASS_SECRET",
]);

function stageDiagnostic(line) {
  const [, code, message] = /^(?:(?:::error::)|(?:##\[error\]\s*))?\[PORTFOLIO_AI_([A-Z_]+)\]\s*(.*)$/u.exec(line) ?? [];
  if (!Object.hasOwn(remedies, code)) return;
  if (code === "INPUT") {
    const name = /^(?:Add|Set a valid) ([A-Z][A-Z0-9_]+)\b/u.exec(message)?.[1];
    if (setupSecretNames.has(name)) return "Add or update " + name + " in GitHub Actions Secrets, then rerun check.";
    if (configNames.has(name)) return "Correct " + name + " in GitHub Actions Variables, then rerun check.";
  }
  return remedies[code];
}

export function readStageResult(output, succeeded) {
  const fields = output.split(/\r?\n/u).map(line => line.split("\t")).filter(([job]) => job === "deploy");
  const content = columns => columns.slice(2).join("\t").replace(/^\d{4}-\d\d-\d\dT\S+\s/u, "");
  if (!succeeded) {
    const eligibleSteps = [readyStep, "Check quota connection", "Check Vercel assistant project", "Deploy staged production candidate", "Validate source revision", "Prepare clean source"];
    const issue = fields.filter(([, step]) => eligibleSteps.includes(step)).map(content).map(stageDiagnostic).find(Boolean);
    return { issue: issue ?? "Open the failed GitHub Actions step and follow its setup error." };
  }
  const verification = fields.filter(([, step]) => step === readyStep).map(content);
  const urls = verification.filter(line => /^PORTFOLIO_AI_STAGED_URL=https:\/\/[a-z0-9][a-z0-9-]*\.vercel\.app$/u.test(line));
  const ids = verification.filter(line => /^PORTFOLIO_AI_STAGED_DEPLOYMENT_ID=dpl_[a-z0-9]+$/iu.test(line));
  if (urls.length !== 1 || ids.length !== 1) return { issue: "The run completed without an unambiguous verified deployment. Review its GitHub Actions summary." };
  return { url: urls[0].split("=")[1] + "/setup", deploymentId: ids[0].split("=")[1] };
}

export async function verifyRun(target, client, registered, id, expectedSha) {
  const run = await client.readRun(id);
  checkedRun(target, run, registered, expectedSha);
  if (run.id !== id) throw new Error("GitHub returned a different workflow run.");
  const runUrl = setupRunLink(target.repository, id);
  if (run.status !== "completed") return { runUrl, pending: true };
  if (!expectedSha && await client.readWorkflow(run.head_sha) !== "current") throw new Error("This run used a different workflow version.");
  let output;
  try { output = await client.logs(run); }
  catch { return { runUrl, issue: "GitHub could not read this run's job log. Open the run to review the result." }; }
  return { runUrl, ...readStageResult(output, run.conclusion === "success") };
}

export async function stageRun(target, client, registered, callbacks = {}) {
  const { sleep = delay, onRun = () => {}, onDispatch = () => {} } = callbacks;
  const request = randomBytes(12).toString("hex");
  const title = "Portfolio AI setup " + request;
  await client.assertIdle(registered);
  const current = await client.snapshot();
  if (current.workflow !== "current") throw new Error("Publish the current reviewed deployment workflow to the default branch before staging.");
  onDispatch(setupRunLink(target.repository), title);
  try { await client.dispatch(request); }
  catch { throw new Error("GitHub did not confirm the staging request. Check Actions for " + title + " before retrying."); }
  let id;
  for (let attempt = 0; attempt < 24; attempt++) {
    const matches = (await client.findRuns()).workflow_runs.filter(run => run.display_title === title);
    if (matches.length > 1) throw new Error("More than one run matched this setup request. Review GitHub Actions before retrying.");
    if (matches.length) {
      checkedRun(target, matches[0], registered, current.sha);
      id = matches[0].id;
      break;
    }
    await sleep(2500);
  }
  if (!id) throw new Error("GitHub has not listed " + title + " yet. Check Actions before retrying.");
  onRun(id, setupRunLink(target.repository, id));
  for (let attempt = 0; attempt < 115; attempt++) {
    const result = await verifyRun(target, client, registered, id, current.sha);
    if (!result.pending) return result;
    await sleep(12_000);
  }
  return { runUrl: setupRunLink(target.repository, id), pending: true };
}
