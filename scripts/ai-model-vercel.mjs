import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import { delimiter, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { debuglog, promisify } from "node:util";
import { modelEnvironment, promptForModel } from "./ai-model-local.mjs";
import { normalizePortfolioOrigin, readVercelLink, resolveSetupExecutable } from "./ai-model-targets.mjs";

const kit = fileURLToPath(new URL("../", import.meta.url));
const exec = promisify(execFile);
const childProcessDebug = debuglog("child_process");
const isolatedVariables = /^(?:OPENAI_API_KEY|QWEN_API_KEY|DASHSCOPE_API_KEY|AI_GATEWAY_API_KEY|SUPABASE_(?:SECRET_KEY|SERVICE_ROLE_KEY)|PORTFOLIO_.*(?:_KEY|_TOKEN)|PORTFOLIO_HOSTED_QUOTA_DATABASE_URL|PORTFOLIO_HOSTED_MODEL|PORTFOLIO_AI_PROVIDER|PORTFOLIO_AI_CUSTOM_BASE_URL|VERCEL_ORG_ID|VERCEL_PROJECT_ID|NODE_DEBUG(?:_NATIVE)?|NODE_OPTIONS|NODE_PATH|VERCEL_DEBUG|DEBUG)$/iu;

async function vercelCommand(cwd, env) {
  if (process.platform !== "win32") {
    const executable = await resolveSetupExecutable("vercel", env);
    if (executable) return [executable];
  } else {
    // Launch the npm CLI entry point directly, without a shell or a .cmd shim.
    const path = Object.entries(env).find(([name]) => name.toUpperCase() === "PATH")?.[1] ?? "";
    const lookup = [cwd, ...path.split(delimiter).map(dir => dir.trim().replace(/^"(.*)"$/u, "$1"))];
    for (const directory of lookup.filter(isAbsolute)) {
      const cli = join(directory, "node_modules", "vercel", "dist", "vc.js");
      if (await access(cli).then(() => true, () => false)) return [process.execPath, cli];
    }
  }
  throw new Error("Install Vercel CLI with npm, sign in, and run vercel link in the Source Kit folder.");
}

export async function deployVercelModel({ provider, off = false, portfolioUrl } = {}, {
  cwd = kit, env = process.env, command = vercelCommand, prompt = promptForModel, run = exec, log = console.log,
} = {}) {
  // The parent Node process can log the complete env before the child starts.
  if (childProcessDebug.enabled) throw new Error("Disable Node child-process debug logging and restart setup before deploying.");
  const link = await readVercelLink(cwd);
  if (!link) throw new Error("Run vercel link in the Source Kit folder and select your existing assistant project.");
  const origin = portfolioUrl === undefined ? undefined : normalizePortfolioOrigin(portfolioUrl);
  const [executable, ...prefix] = await command(cwd, env);
  log("Create a candidate for your linked Vercel assistant. Your live domain stays on its current deployment.");
  const runtime = { PORTFOLIO_HOSTED_MODEL: off ? "0" : "1" };
  if (origin) runtime.PORTFOLIO_SITE_ORIGIN = origin;
  if (!off) {
    const model = await prompt({ provider });
    Object.assign(runtime, modelEnvironment(model, env));
  }
  const args = [...prefix, "deploy", "--yes", "--prod", "--skip-domain", "--archive=tgz",
    ...(origin ? ["--build-env", "PORTFOLIO_SITE_ORIGIN"] : []),
    ...Object.keys(runtime).flatMap(name => ["--env", name]),
  ];
  const inherited = Object.fromEntries(Object.entries(env).filter(([name]) => !isolatedVariables.test(name)));
  log("Building the assistant on Vercel. Follow progress in the project dashboard.");
  let stdout;
  try {
    // Only variable names go on the command line. CLI output and errors may contain credentials.
    ({ stdout } = await run(executable, args, { cwd, windowsHide: true, env: {
      ...inherited, VERCEL_ORG_ID: link.orgId, VERCEL_PROJECT_ID: link.projectId, ...runtime,
    } }));
  } catch {
    throw new Error("Vercel did not complete the deployment. Check your login and the linked project's deployment status and build logs.");
  }
  const url = stdout.split(/\r?\n/u).map(line => line.trim()).find(line => /^https:\/\/[a-z0-9][a-z0-9-]*\.vercel\.app$/u.test(line));
  if (url) log("Check the configured model at " + url + "/setup/ai-answers");
  else log("Open the new deployment in Vercel and check /setup/ai-answers.");
  log(off ? "Confirm the candidate uses excerpts before promoting it in Vercel."
    : "Try a cited answer on the candidate before promoting it in Vercel.");
  if (off) log("Revoke retired keys at the provider. Older deployments keep their saved credentials.");
}
