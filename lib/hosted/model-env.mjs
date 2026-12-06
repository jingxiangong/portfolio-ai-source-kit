import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseEnv } from "node:util";

export const hostedModelEnvFile = ".env.portfolio-ai";
const providerKeys = ["QWEN_API_KEY", "OPENAI_API_KEY", "AI_GATEWAY_API_KEY"];
const managedSettings = ["PORTFOLIO_HOSTED_MODEL", "PORTFOLIO_AI_PROVIDER", ...providerKeys];
const buildSettings = [
  ...providerKeys, ...providerKeys.map(name => "NEXT_PUBLIC_" + name), "PORTFOLIO_HOSTED_QUOTA_DATABASE_URL",
];

async function readEnvFile(path) {
  try { return parseEnv(await readFile(path, "utf8")); }
  catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

export async function loadHostedModelEnvironment(env = process.env, cwd = process.cwd()) {
  if (env.PORTFOLIO_HOSTED_MODEL === "0") return env;
  if (env.VERCEL || env.VERCEL_ENV || env.VERCEL_TARGET_ENV || env.VERCEL_URL || env.VERCEL_DEPLOYMENT_ID) return env;
  const saved = await readEnvFile(join(cwd, hostedModelEnvFile));
  const settings = Object.fromEntries(managedSettings.filter(name => Object.hasOwn(saved, name)).map(name => [name, saved[name]]));
  return { ...env, ...settings };
}

export async function assertHostedModelBuildEnvironment(env = process.env, cwd = process.cwd()) {
  const containsProviderKey = values => buildSettings.some(name => values[name]?.trim());
  const message = "Keep model API keys out of the Hosted build. Keep quota database credentials in the private runtime as well.";
  if (containsProviderKey(env)) throw new Error(message);
  for (const name of [".env", ".env.local", ".env.production", ".env.production.local"]) {
    if (containsProviderKey(await readEnvFile(join(cwd, name)))) throw new Error(message);
  }
}
