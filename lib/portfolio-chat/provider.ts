import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createGateway } from "ai";
import { containsModelCredential, parseModelBaseUrl, validatedModelId } from "./model-settings.mjs";
import { createGuardedModelFetch } from "./model-transport";

type Environment = Record<string, string | undefined>;

const qwenBaseUrl = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1";
const qwenFlashModel = /^qwen3\.7-flash(?:-\d{4}-\d{2}-\d{2})?$/u;
const openAIDefaultModel = "gpt-4o-mini";

export function isDefaultPublicModel(provider: string, modelId: string): boolean {
  return provider === "qwen" ? qwenFlashModel.test(modelId) : provider === "openai" && modelId === openAIDefaultModel;
}

export function configureModel(env: Environment, customFetch?: typeof fetch, { allowCustom = false } = {}) {
  const transport: typeof fetch = (input, options) =>
    (customFetch ?? fetch)(input, { ...options, redirect: "error" });
  const provider = env.PORTFOLIO_AI_PROVIDER?.trim() || "qwen";
  if (provider === "custom") {
    if (!allowCustom) return null;
    const apiKey = env.PORTFOLIO_AI_CUSTOM_API_KEY?.trim();
    const modelId = validatedModelId(env.PORTFOLIO_AI_MODEL, env);
    const base = parseModelBaseUrl(env.PORTFOLIO_AI_CUSTOM_BASE_URL, true);
    if (!apiKey || !modelId || !base || containsModelCredential(base.href, env)) return null;
    const custom = createOpenAICompatible({
      name: "custom",
      apiKey,
      baseURL: base.href.replace(/\/+$/u, ""),
      supportsStructuredOutputs: true,
      fetch: createGuardedModelFetch(base, customFetch),
    });
    return {
      provider, modelId, model: custom.chatModel(modelId), providerOptions: undefined,
      containsCredential: (value: string) => value.includes(apiKey),
    };
  }
  if (provider === "openai") {
    const apiKey = env.OPENAI_API_KEY?.trim();
    const modelId = validatedModelId(env.PORTFOLIO_AI_MODEL?.trim() || openAIDefaultModel, env);
    if (!apiKey || !modelId) return null;
    const openai = createOpenAI({ apiKey, baseURL: "https://api.openai.com/v1", fetch: transport });
    return { provider, modelId, model: openai(modelId), providerOptions: { openai: { store: false } } };
  }
  if (provider === "gateway") {
    const apiKey = env.AI_GATEWAY_API_KEY?.trim();
    const modelId = validatedModelId(env.PORTFOLIO_AI_MODEL?.trim() || "openai/gpt-4o-mini", env);
    if (!apiKey || !modelId) return null;
    return { provider, modelId, model: createGateway({ apiKey, fetch: transport })(modelId), providerOptions: undefined };
  }
  if (provider !== "qwen" || !env.QWEN_API_KEY?.trim()) return null;
  const key = env.QWEN_API_KEY.trim();
  const override = env.QWEN_BASE_URL?.trim();
  const url = parseModelBaseUrl(override || qwenBaseUrl);
  const modelId = validatedModelId(env.QWEN_MODEL?.trim() || "qwen3.7-flash", env);
  if (!url || !modelId || (override && containsModelCredential(url.href, env)) || key.startsWith("sk-sp-")) return null;
  const officialEndpoint = /^(?:dashscope(?:-[\w-]+)?|[\w-]+\.[\w-]+\.maas)\.aliyuncs\.com$/u.test(url.hostname);
  const jsonMode = env.QWEN_JSON_MODE?.trim() || (officialEndpoint ? "object" : "schema");
  if (jsonMode !== "schema" && jsonMode !== "object") return null;
  const option = env.QWEN_ENABLE_THINKING?.trim();
  if (option && option !== "true" && option !== "false") return null;
  const thinking = option ? option === "true"
    : qwenFlashModel.test(modelId) ? false : undefined;
  const qwen = createOpenAICompatible({
    name: "qwen",
    apiKey: key,
    baseURL: url.href.replace(/\/+$/u, ""),
    supportsStructuredOutputs: jsonMode === "schema",
    fetch: override ? createGuardedModelFetch(url, customFetch) : transport,
    transformRequestBody: (body) => thinking === undefined ? body : { ...body, enable_thinking: thinking },
  });
  return { provider, modelId, model: qwen.chatModel(modelId), providerOptions: undefined, jsonMode };
}
