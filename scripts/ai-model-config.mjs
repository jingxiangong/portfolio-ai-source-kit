import { normalizePortfolioOrigin, normalizeSupabaseUrl, validAssistantOrgId, validAssistantProjectId } from "./ai-model-targets.mjs";

export const modelFlag = "PORTFOLIO_HOSTED_MODEL";
export const autoPromoteFlag = "PORTFOLIO_AI_AUTO_PROMOTE";
const providerName = "PORTFOLIO_AI_PROVIDER";
const loggingFlag = "PORTFOLIO_HOSTED_QUESTION_LOG";
const quotaUrl = "PORTFOLIO_AI_QUOTA_SUPABASE_URL";
const loggingUrl = "PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_URL";
const providerKeys = { qwen: "QWEN_API_KEY", openai: "OPENAI_API_KEY", gateway: "AI_GATEWAY_API_KEY" };
const quotaKey = "PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY";
const loggingKey = "PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_SECRET_KEY";
const qwenUrl = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1";
const qwenModel = "qwen3.7-flash";
const defaults = {
  PORTFOLIO_AI_QUOTA_PER_MINUTE: "3",
  PORTFOLIO_AI_QUOTA_PER_DAY: "15",
  PORTFOLIO_AI_DAILY_BUDGET_USD: "0.50",
  PORTFOLIO_AI_INPUT_USD_PER_MILLION: "0.25",
  PORTFOLIO_AI_OUTPUT_USD_PER_MILLION: "1",
};
const limits = Object.keys(defaults);
const configuration = [
  "ASSISTANT_VERCEL_ORG_ID", "ASSISTANT_VERCEL_PROJECT_ID", "PORTFOLIO_SITE_ORIGIN", quotaUrl,
];
const maintenance = [
  providerName, "PORTFOLIO_AI_MODEL", "QWEN_BASE_URL", "QWEN_MODEL", "QWEN_JSON_MODE", "QWEN_ENABLE_THINKING",
  "PORTFOLIO_AI_TIMING", "PORTFOLIO_AI_SOURCE_REVISION", ...limits,
];
const credentialPattern = /(?:sk-(?:sp-)?|sb_secret_|sb_publishable_|gh[pousr]_|github_pat_)[a-z0-9_-]{16,}/iu;
export const configNames = new Set([
  ...configuration, ...maintenance, modelFlag, autoPromoteFlag, loggingFlag, loggingUrl,
  "PORTFOLIO_VERCEL_PROJECT_ID", "PORTFOLIO_RETRIEVAL_MODE",
]);

const flag = value => value === "0" || value === "1";
const positive = value => typeof value === "string" && value.trim() && Number.isFinite(Number(value)) && Number(value) > 0;
const integerLimit = (value, max) => positive(value) && Number.isInteger(Number(value)) && Number(value) <= max;
const origin = value => {
  try { return normalizePortfolioOrigin(value); } catch { return undefined; }
};
const supabase = value => {
  try { return normalizeSupabaseUrl(value); } catch { return undefined; }
};

function compatibleQwenUrl(value) {
  const url = URL.parse(value);
  return !!url && url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash &&
    /\/compatible-mode\/v1\/?$/u.test(url.pathname) && !/(?:^|[.-])(?:coding|token-plan)(?:[.-]|$)/iu.test(url.hostname);
}

const validators = {
  [providerName]: value => Object.hasOwn(providerKeys, value),
  PORTFOLIO_AI_MODEL: value => /^[a-z0-9][a-z0-9._\/:-]{0,127}$/iu.test(value),
  QWEN_BASE_URL: compatibleQwenUrl,
  QWEN_MODEL: value => /^[a-z0-9][a-z0-9._\/:-]{0,127}$/iu.test(value),
  QWEN_JSON_MODE: value => ["object", "schema"].includes(value),
  QWEN_ENABLE_THINKING: value => ["true", "false"].includes(value),
  PORTFOLIO_AI_TIMING: flag,
  PORTFOLIO_AI_SOURCE_REVISION: value => /^[a-f0-9]{40}$/u.test(value),
  PORTFOLIO_AI_QUOTA_PER_MINUTE: value => integerLimit(value, 10_000),
  PORTFOLIO_AI_QUOTA_PER_DAY: value => integerLimit(value, 1_000_000),
  PORTFOLIO_AI_DAILY_BUDGET_USD: positive,
  PORTFOLIO_AI_INPUT_USD_PER_MILLION: positive,
  PORTFOLIO_AI_OUTPUT_USD_PER_MILLION: positive,
};

const targetHints = {
  ASSISTANT_VERCEL_ORG_ID: "Use a linked assistant checkout or provide its team with --vercel-team.",
  ASSISTANT_VERCEL_PROJECT_ID: "Use a linked assistant checkout or provide its project with --vercel-project.",
  PORTFOLIO_SITE_ORIGIN: "Use --assistant-url for a public Vercel setup page, or enter the website with --portfolio-url.",
  [quotaUrl]: "Enter the quota project's public API URL with --quota-url.",
};

export function maintenanceSettings(entries = []) {
  const changes = new Map();
  for (const entry of entries) {
    const boundary = entry.indexOf("=");
    const name = entry.slice(0, boundary);
    if (boundary < 1 || !maintenance.includes(name) || changes.has(name)) {
      throw new Error("Each --set takes a supported model variable as NAME=value, once per setting. See --help.");
    }
    const value = entry.slice(boundary + 1);
    if (value.trim() !== value || credentialPattern.test(value) || !validators[name](value)) {
      throw new Error("Enter a valid public value for " + name + ".");
    }
    changes.set(name, value);
  }
  return changes;
}

function inspect(target, values, secrets, requireModelFlag) {
  const issues = [];
  const requiredSecrets = ["VERCEL_TOKEN"];
  const check = (name, valid) => {
    if (!valid) issues.push(["Set a valid Actions variable " + name + ".", targetHints[name]].filter(Boolean).join(" "));
  };
  const read = name => values.get(name);
  const project = read("ASSISTANT_VERCEL_PROJECT_ID");
  const publicTeam = read("ASSISTANT_VERCEL_ORG_ID");
  check("ASSISTANT_VERCEL_ORG_ID", validAssistantOrgId(publicTeam) && !credentialPattern.test(publicTeam));
  check("ASSISTANT_VERCEL_PROJECT_ID", validAssistantProjectId(project) && !credentialPattern.test(project));
  if ((target.assistantProjectId && target.assistantProjectId !== project) ||
      (target.assistantOrgId && target.assistantOrgId !== read("ASSISTANT_VERCEL_ORG_ID"))) {
    issues.push("The saved Vercel target differs from the selected assistant. Review the project and team in GitHub.");
  }
  if (project && (project === read("PORTFOLIO_VERCEL_PROJECT_ID") ||
      (target.portfolioProjectIds ?? [target.portfolioProjectId]).includes(project))) {
    issues.push("Choose the separate Vercel assistant project. The selected ID belongs to the portfolio project.");
  }
  check("PORTFOLIO_SITE_ORIGIN", origin(read("PORTFOLIO_SITE_ORIGIN")) &&
    origin(read("PORTFOLIO_SITE_ORIGIN")) !== target.assistantUrl);
  if (target.portfolioOrigin && target.portfolioOrigin !== origin(read("PORTFOLIO_SITE_ORIGIN"))) {
    issues.push("The saved website differs from the selected portfolio origin. Review the website in GitHub.");
  }
  if (requireModelFlag || read(modelFlag)) check(modelFlag, flag(read(modelFlag)));
  if (read(loggingFlag)) check(loggingFlag, flag(read(loggingFlag)));
  if (read("PORTFOLIO_AI_TIMING")) check("PORTFOLIO_AI_TIMING", flag(read("PORTFOLIO_AI_TIMING")));
  if (read("PORTFOLIO_RETRIEVAL_MODE")) check("PORTFOLIO_RETRIEVAL_MODE", ["keyword", "hybrid"].includes(read("PORTFOLIO_RETRIEVAL_MODE")));
  if (read("PORTFOLIO_AI_SOURCE_REVISION")) check("PORTFOLIO_AI_SOURCE_REVISION", validators.PORTFOLIO_AI_SOURCE_REVISION(read("PORTFOLIO_AI_SOURCE_REVISION")));

  const enabled = read(modelFlag) === "1";
  const provider = read(providerName) || "qwen";
  const sharedQuota = enabled && !read(loggingUrl) && !secrets.has(loggingKey);
  if (enabled) {
    check(providerName, validators[providerName](provider));
    if (Object.hasOwn(providerKeys, provider)) requiredSecrets.push(providerKeys[provider]);
    requiredSecrets.push(quotaKey);
    check(quotaUrl, supabase(read(quotaUrl)));
    if (provider === "qwen") {
      for (const name of ["QWEN_BASE_URL", "QWEN_MODEL", "QWEN_JSON_MODE", "QWEN_ENABLE_THINKING"]) {
        if (read(name)) check(name, !credentialPattern.test(read(name)) && validators[name](read(name)));
      }
    } else if (read("PORTFOLIO_AI_MODEL")) {
      check("PORTFOLIO_AI_MODEL", validators.PORTFOLIO_AI_MODEL(read("PORTFOLIO_AI_MODEL")) &&
        (provider !== "gateway" || /^[^/]+\/[^/]+$/u.test(read("PORTFOLIO_AI_MODEL"))));
    }
    const preset = provider === "qwen" && (read("QWEN_BASE_URL") || qwenUrl).replace(/\/$/u, "") === qwenUrl &&
      (read("QWEN_MODEL") || qwenModel) === qwenModel && [undefined, "", "false"].includes(read("QWEN_ENABLE_THINKING"));
    const quota = Object.fromEntries(limits.map(name => [name, read(name) || (preset ? defaults[name] : undefined)]));
    for (const name of limits) check(name, validators[name](quota[name]));
    const daily = Number(quota.PORTFOLIO_AI_DAILY_BUDGET_USD);
    const minimum = Math.ceil(100_000 * Number(quota.PORTFOLIO_AI_INPUT_USD_PER_MILLION) +
      700 * Number(quota.PORTFOLIO_AI_OUTPUT_USD_PER_MILLION)) / 1_000_000;
    if (minimum > daily) issues.push("Increase the daily reservation budget or correct the model pricing. The budget must cover one reservation.");
  }
  if (read(loggingFlag) === "1" && !sharedQuota) {
    check(loggingUrl, supabase(read(loggingUrl)));
    requiredSecrets.push(loggingKey);
  }
  return { issues, missingSecrets: requiredSecrets.filter(name => !secrets.has(name)), provider, enabled };
}

export function planConfiguration(target, state, options = {}) {
  const { model, quotaProject, maintenance: updates = new Map() } = options;
  const errors = [];
  const proposed = new Map();
  const { effective, local, secrets } = state;
  const quotaOrigin = quotaProject === undefined ? undefined : normalizeSupabaseUrl(quotaProject);
  const inputs = [
    [configuration[0], target.assistantOrgId, value => value],
    [configuration[1], target.assistantProjectId, value => value],
    [configuration[2], target.portfolioOrigin, origin],
    [quotaUrl, quotaOrigin, supabase],
  ];
  for (const [name, desired, normalize] of inputs) {
    if (desired === undefined) continue;
    const saved = effective.get(name);
    if (saved !== undefined && normalize(saved) !== desired) {
      errors.push(name + " already points somewhere else. Review the selected target and the existing GitHub setting.");
    } else if (local.get(name) === undefined) {
      proposed.set(name, desired);
    }
  }
  for (const [name, value] of updates) proposed.set(name, value);
  if (model !== undefined && !["on", "off"].includes(model)) throw new Error("Use --model on or --model off.");
  if (model !== undefined) proposed.set(modelFlag, model === "on" ? "1" : "0");
  if (!effective.has(modelFlag) && !proposed.has(modelFlag)) proposed.set(modelFlag, "0");
  const changes = [...proposed].filter(([name, value]) => local.get(name) !== value);
  if (changes.length && local.get(autoPromoteFlag) !== "0") changes.unshift([autoPromoteFlag, "0"]);
  const wanted = new Map([...effective, ...changes]);
  const check = inspect(target, wanted, secrets, true);
  const nextCheck = !check.enabled && model !== "off" ? inspect(target, new Map([...wanted, [modelFlag, "1"]]), secrets, true) : check;
  return {
    changes: changes.map(([name, value]) => ({ name, value, previous: local.get(name) })),
    issues: [...errors, ...check.issues],
    missingSecrets: nextCheck.missingSecrets,
    enableIssues: nextCheck === check ? [] : nextCheck.issues.filter(issue => !check.issues.includes(issue)),
    modelEnabled: check.enabled,
    provider: nextCheck.provider,
    identity: {
      portfolio: origin(wanted.get("PORTFOLIO_SITE_ORIGIN")),
      quota: supabase(wanted.get(quotaUrl)),
      team: validAssistantOrgId(wanted.get("ASSISTANT_VERCEL_ORG_ID")) && !credentialPattern.test(wanted.get("ASSISTANT_VERCEL_ORG_ID"))
        ? wanted.get("ASSISTANT_VERCEL_ORG_ID") : undefined,
      project: validAssistantProjectId(wanted.get("ASSISTANT_VERCEL_PROJECT_ID")) && !credentialPattern.test(wanted.get("ASSISTANT_VERCEL_PROJECT_ID"))
        ? wanted.get("ASSISTANT_VERCEL_PROJECT_ID") : undefined,
    },
  };
}

export function stageConfiguration(target, state) {
  const check = inspect(target, state.effective, state.secrets, true);
  const issues = [...check.issues, ...check.missingSecrets.map(name => "Add Actions secret " + name + ".")];
  if (state.effective.get(autoPromoteFlag) === "1") {
    issues.push("Pause automatic promotion in GitHub Actions before staging model setup. Use configure --apply --pause.");
  }
  return issues;
}
