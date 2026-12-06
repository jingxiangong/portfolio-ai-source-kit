import { isIP } from "node:net";

const modelIdPattern = /^[a-z0-9][a-z0-9._/:\-]{0,127}$/iu;
const credentialPattern = /(?:sk-(?:sp-)?|sb_secret_|sb_publishable_|gh[pousr]_|github_pat_)[a-z0-9_-]{16,}/iu;
const credentialName = /^(?:NEXT_PUBLIC_)?(?:OPENAI_API_KEY|QWEN_API_KEY|DASHSCOPE_API_KEY|AI_GATEWAY_API_KEY|VERCEL_TOKEN|GITHUB_TOKEN|GH_TOKEN|SUPABASE_(?:SECRET_KEY|SERVICE_ROLE_KEY)|PORTFOLIO_.*(?:_KEY|_TOKEN))$/iu;

/**
 * @param {unknown} value
 * @param {Record<string, string | undefined>} env
 * @returns {string | null}
 */
export function validatedModelId(value, env) {
  if (typeof value !== "string" || !modelIdPattern.test(value) || containsModelCredential(value, env)) return null;
  return value;
}

/**
 * @param {string} value
 * @param {Record<string, string | undefined>} env
 */
export function containsModelCredential(value, env) {
  if (credentialPattern.test(value)) return true;
  for (const [name, configured] of Object.entries(env)) {
    const secret = credentialName.test(name) && configured?.trim();
    if (secret && (value === secret || (secret.length >= 8 && value.includes(secret)))) return true;
  }
  return false;
}

/** @param {unknown} value */
export function parseModelBaseUrl(value, custom = false) {
  if (typeof value !== "string" || !/^https:\/\//iu.test(value) || value.length > 1024 || /[\\\s\p{Cc}]/u.test(value)) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  const hostname = url.hostname;
  if (url.protocol !== "https:" || url.username || url.password || /[?#]/u.test(url.href) ||
      (!custom && /(?:^|[.-])(?:coding|token-plan)(?:[.-]|$)/iu.test(hostname)) ||
      /\/chat\/completions\/?$/iu.test(url.pathname)) return null;
  if (isIP(hostname.replace(/^\[|\]$/gu, "")) || hostname.length > 253 ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(hostname) ||
      /\.(?:localhost|local|internal|home|lan|arpa)$/u.test(hostname)) return null;
  if (custom && (url.port || !/^(?:\/[a-z0-9_~-]+)*\/?$/iu.test(url.pathname))) return null;
  url.pathname = url.pathname.replace(/\/+$/u, "");
  return url;
}
