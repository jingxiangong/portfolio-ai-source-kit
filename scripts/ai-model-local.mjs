import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstat, mkdtemp, readFile, realpath, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { parseEnv } from "node:util";
import { hostedModelEnvFile } from "../lib/hosted/model-env.mjs";
import { containsModelCredential, parseModelBaseUrl, validatedModelId } from "../lib/portfolio-chat/model-settings.mjs";
import { resolveSetupExecutable } from "./ai-model-targets.mjs";

const providers = {
  qwen: { label: "Qwen", keyName: "QWEN_API_KEY" },
  openai: { label: "OpenAI", keyName: "OPENAI_API_KEY" },
  custom: { label: "Custom", keyName: "PORTFOLIO_AI_CUSTOM_API_KEY" },
};

function validateProvider(provider, native = false) {
  if (provider === "custom" && native) throw new Error("Custom Provider is available for Hosted setup only.");
  if (!Object.hasOwn(providers, provider)) throw new Error("Choose Qwen or OpenAI, or use --provider custom for Hosted setup.");
  return providers[provider];
}

function validateKey(provider, apiKey) {
  const token = provider === "custom" ? /^[a-z0-9._~+/=-]{1,512}$/iu : /^[a-z0-9._+/=-]{1,512}$/iu;
  if (typeof apiKey !== "string" || !token.test(apiKey)) {
    throw new Error("Enter a valid API key.");
  }
  if (provider === "qwen" && apiKey.startsWith("sk-sp-")) {
    throw new Error("Use a pay-as-you-go Model Studio API key for Qwen.");
  }
}

export function modelEnvironment({ provider, apiKey, baseUrl, modelId }, knownEnv = process.env) {
  const { keyName } = validateProvider(provider);
  validateKey(provider, apiKey);
  const settings = { PORTFOLIO_AI_PROVIDER: provider, [keyName]: apiKey };
  if (provider !== "custom") return settings;

  const url = parseModelBaseUrl(baseUrl, true);
  if (!url || containsModelCredential(url.href, knownEnv) || containsModelCredential(url.href, settings)) {
    throw new Error("Enter a public HTTPS API base URL on the default port without credentials.");
  }
  const name = validatedModelId(modelId, knownEnv);
  if (!name || !validatedModelId(name, settings)) throw new Error("Enter a valid Model ID without credentials.");
  return { ...settings, PORTFOLIO_AI_CUSTOM_BASE_URL: url.href.replace(/\/+$/u, ""), PORTFOLIO_AI_MODEL: name };
}

export async function promptForModel({ provider, native = false } = {}) {
  if (provider !== undefined) validateProvider(provider, native);
  const { stdin, stdout } = process;
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error("Run AI Model Setup in an interactive terminal to enter your key securely.");
  }

  let hidden = false;
  const output = new Writable({
    write(chunk, encoding, callback) {
      if (hidden) callback();
      else stdout.write(chunk, encoding, callback);
    },
  });
  const prompt = createInterface({ input: stdin, output, terminal: true });
  const abort = new AbortController();
  prompt.on("SIGINT", () => abort.abort());
  prompt.on("close", () => abort.abort());
  const options = { signal: abort.signal };
  const readHidden = async label => {
    stdout.write(label);
    hidden = true;
    try { return (await prompt.question("", options)).trim(); }
    finally {
      hidden = false;
      stdout.write("\n");
    }
  };

  try {
    if (provider === undefined) {
      const choice = (await prompt.question("Select [1] Qwen or [2] OpenAI (default: 1): ", options)).trim().toLowerCase();
      provider = ({ "": "qwen", 1: "qwen", 2: "openai" })[choice] ?? choice;
    }
    const { label, keyName } = validateProvider(provider, native);
    const model = { provider, keyName };
    if (provider === "custom") {
      model.baseUrl = await readHidden("HTTPS API base URL (hidden): ");
      if (!parseModelBaseUrl(model.baseUrl, true)) throw new Error("Enter a public HTTPS API base URL on the default port.");
      model.modelId = await readHidden("Model ID (hidden): ");
      if (!validatedModelId(model.modelId, process.env)) throw new Error("Enter a valid Model ID without credentials.");
    }
    model.apiKey = await readHidden(`${label} API key (hidden): `);
    modelEnvironment(model);
    return model;
  } catch (error) {
    if (abort.signal.aborted) throw new Error("AI Model Setup cancelled.");
    throw error;
  } finally {
    prompt.close();
  }
}

async function statIfPresent(path) {
  try { return await lstat(path); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
}

async function inGitCheckout(directory) {
  for (let path = directory; ; path = dirname(path)) {
    if (await statIfPresent(join(path, ".git"))) return true;
    if (dirname(path) === path) return false;
  }
}

async function gitIgnoreCheck(directory) {
  if (!await inGitCheckout(directory)) return () => true;
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/iu.test(name)));
  const git = await resolveSetupExecutable("git", env);
  if (!git) throw new Error("Git is needed to verify that the model environment file is ignored in this checkout.");
  return filename => spawnSync(git, ["check-ignore", "-q", "--", filename], {
    cwd: directory, env, stdio: "ignore", timeout: 5_000, windowsHide: true,
  }).status === 0;
}

async function readLocalEnv(path, filename) {
  const file = await statIfPresent(path);
  if (!file) return "";
  if (!file.isFile() || file.nlink > 1) throw new Error(`Use a regular, unlinked ${filename} file in the app directory.`);
  return readFile(path, "utf8");
}

// Match complete assignments, including quoted multiline values, so unrelated entries stay intact.
const assignment = /^[^\S\r\n]*(?:export[ \t]+)?([\w.-]+)(?:[ \t]*=[ \t]*|:[ \t]+)(?:'(?:\\'|[^'])*'|"(?:\\"|[^"])*"|`(?:\\`|[^`])*`)?[^\r\n]*(?:\r?\n|$)/gmu;

export async function saveLocalModel(destination, model, { native = false, off = false } = {}) {
  const directory = await realpath(destination).catch(() => undefined);
  if (!directory || !(await statIfPresent(join(directory, "package.json")))?.isFile()) {
    throw new Error("Run setup in the server app directory containing package.json, or pass that folder to local.");
  }

  const filename = native ? ".env.local" : hostedModelEnvFile;
  const envPath = join(directory, filename);
  const ignored = await gitIgnoreCheck(directory);
  if (!ignored(filename)) {
    throw new Error(`Keep ${filename} untracked and add it to .gitignore before running setup.`);
  }

  const prior = await readLocalEnv(envPath, filename);
  const settings = { [native ? "PORTFOLIO_AI_MODEL_ENABLED" : "PORTFOLIO_HOSTED_MODEL"]: off ? "0" : "1" };
  let label;
  if (!off) {
    const chosen = model.apiKey === undefined ? await promptForModel({ ...model, native }) : model;
    label = validateProvider(chosen.provider, native).label;
    const knownEnv = chosen.provider === "custom" ? { ...process.env, ...parseEnv(prior) } : process.env;
    Object.assign(settings, modelEnvironment(chosen, knownEnv));
  }
  const current = prior.replace(assignment, (line, name) => Object.hasOwn(settings, name) ? "" : line);
  const newline = prior.includes("\r\n") ? "\r\n" : "\n";
  const lines = Object.entries(settings).map(([key, value]) => `${key}=${value}`);
  const updated = current + (current && !current.endsWith("\n") ? newline : "") + lines.join(newline) + newline;

  const temporaryName = `${filename}.${randomUUID()}.tmp`;
  const temporaryDirectory = !ignored(temporaryName)
    ? await mkdtemp(join(tmpdir(), "portfolio-ai-"))
    : undefined;
  const pending = join(temporaryDirectory ?? directory, temporaryName);
  try {
    await writeFile(pending, updated, { flag: "wx", mode: 0o600 });
    if (await readLocalEnv(envPath, filename) !== prior) throw new Error(`${filename} changed during setup. Run setup again.`);
    await rename(pending, envPath);
  } finally {
    await unlink(pending).catch(error => { if (error.code !== "ENOENT") throw error; });
    if (temporaryDirectory) await rmdir(temporaryDirectory);
  }
  return label;
}
