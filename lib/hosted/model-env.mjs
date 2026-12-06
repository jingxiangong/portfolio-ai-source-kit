import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseEnv } from "node:util";

export const hostedModelEnvFile = ".env.portfolio-ai";
const providerKeys = ["QWEN_API_KEY", "OPENAI_API_KEY", "AI_GATEWAY_API_KEY", "PORTFOLIO_AI_CUSTOM_API_KEY"];
const managedSettings = ["PORTFOLIO_HOSTED_MODEL", "PORTFOLIO_AI_PROVIDER", ...providerKeys];
const customSettings = ["PORTFOLIO_AI_CUSTOM_BASE_URL", "PORTFOLIO_AI_MODEL"];
const runtimeSecrets = [
  ...providerKeys,
  "DASHSCOPE_API_KEY",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "PORTFOLIO_AI_ACCESS_TOKEN",
  "PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY",
  "PORTFOLIO_AI_ANALYTICS_SUPABASE_SECRET_KEY",
  "PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_SECRET_KEY",
  "PORTFOLIO_HOSTED_QUOTA_DATABASE_URL",
];
const buildSecrets = new Set([...runtimeSecrets, ...runtimeSecrets.map(name => "NEXT_PUBLIC_" + name)]);

function containsRuntimeSecret(values) {
  return Object.entries(values).some(([name, value]) => buildSecrets.has(name.toUpperCase()) && value?.trim());
}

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
  const names = (saved.PORTFOLIO_AI_PROVIDER ?? env.PORTFOLIO_AI_PROVIDER)?.trim() === "custom"
    ? [...managedSettings, ...customSettings] : managedSettings;
  const settings = Object.fromEntries(names.filter(name => Object.hasOwn(saved, name)).map(name => [name, saved[name]]));
  return { ...env, ...settings };
}

export async function assertHostedModelBuildEnvironment(env = process.env, cwd = process.cwd()) {
  const message = "Keep model API keys out of the Hosted build. Keep database credentials and assistant access tokens in the private runtime.";
  if (containsRuntimeSecret(env)) throw new Error(message);
  for (const name of [".env", ".env.local", ".env.production", ".env.production.local"]) {
    if (containsRuntimeSecret(await readEnvFile(join(cwd, name)))) throw new Error(message);
  }
}
