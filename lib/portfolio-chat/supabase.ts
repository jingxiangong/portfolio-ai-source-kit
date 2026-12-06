import "server-only";

import { modelQuotaBackend, nativeServicesAllowed } from "./runtime-policy";

type Environment = Record<string, string | undefined>;
type SupabaseCredentials = { url?: string; key?: string };
export type AnalyticsEvent = {
  session_id: string;
  event_type: "chat" | "recommendation_click";
  page_path: string;
  project_id?: string | null;
  question_category?: "about" | "project" | "comparison" | "other" | null;
  answer_status?: "answered" | "insufficient" | "clarification" | "error" | null;
  model?: string | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
  latency_ms?: number | null;
};

function config(credentials: SupabaseCredentials) {
  const key = credentials.key?.trim();
  const url = new URL(credentials.url?.trim() ?? "");
  if (url.protocol !== "https:" || url.port || !/^[a-z0-9]+(?:-[a-z0-9]+)*\.supabase\.co$/u.test(url.hostname) || url.username || url.password || url.search || url.hash || url.pathname !== "/" || !key || (!key.startsWith("sb_secret_") && !key.startsWith("eyJ"))) throw new Error("Invalid Supabase configuration");
  const headers: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  return { url, headers };
}

export async function supabasePost(credentials: SupabaseCredentials, endpoint: string, body: object): Promise<Response> {
  const { url, headers } = config(credentials);
  return fetch(new URL(endpoint, url), { method: "POST", headers, body: JSON.stringify(body), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3000) });
}

export function supabaseConnectionConfigured(credentials: SupabaseCredentials): boolean {
  try {
    config(credentials);
    return true;
  } catch {
    return false;
  }
}

export function quotaReservation(env: Environment) {
  const minute = Number(env.PORTFOLIO_AI_QUOTA_PER_MINUTE), day = Number(env.PORTFOLIO_AI_QUOTA_PER_DAY);
  const budget = Number(env.PORTFOLIO_AI_DAILY_BUDGET_USD), inputPrice = Number(env.PORTFOLIO_AI_INPUT_USD_PER_MILLION), outputPrice = Number(env.PORTFOLIO_AI_OUTPUT_USD_PER_MILLION);
  if (!Number.isInteger(minute) || minute < 1 || minute > 10000 || !Number.isInteger(day) || day < 1 || day > 1000000 || !Number.isFinite(budget) || budget <= 0 || !Number.isFinite(inputPrice) || inputPrice <= 0 || !Number.isFinite(outputPrice) || outputPrice <= 0) throw new Error("Invalid quota configuration");
  // The request body is capped at 32 KB, evidence at 18 KB, and output at 700 tokens.
  // Reserve for 100k input tokens at the uncached rate, plus 700 output tokens.
  const reservation = Math.ceil((100000 * inputPrice + 700 * outputPrice) * 1000000 / 1000000) / 1000000;
  if (!Number.isFinite(reservation) || reservation <= 0 || reservation > budget) throw new Error("Quota reservation exceeds budget");
  return { minute, day, budget, reservation };
}

function quotaCredentials(env: Environment): SupabaseCredentials {
  return { url: env.PORTFOLIO_AI_QUOTA_SUPABASE_URL, key: env.PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY };
}

export function supabaseQuotaStatus(env: Environment): "not-configured" | "incomplete" | "configured" {
  if (modelQuotaBackend(env) !== "supabase") return "not-configured";
  const credentials = quotaCredentials(env);
  if (!supabaseConnectionConfigured(credentials)) return "incomplete";
  try {
    quotaReservation(env);
    return "configured";
  } catch {
    return "incomplete";
  }
}

export async function reserveQuota(env: Environment): Promise<boolean> {
  const { minute, day, budget, reservation } = quotaReservation(env);
  const response = await supabasePost(quotaCredentials(env), "/rest/v1/rpc/portfolio_ai_reserve_quota", { p_minute_limit: minute, p_daily_limit: day, p_daily_budget_usd: budget, p_request_reservation_usd: reservation });
  if (!response.ok) throw new Error("Quota service unavailable");
  const allowed: unknown = await response.json();
  if (typeof allowed !== "boolean") throw new Error("Invalid quota response");
  return allowed;
}

export function nativeAnalyticsConnection(request: Request, env: Environment): SupabaseCredentials | undefined {
  if (env.PORTFOLIO_AI_ANALYTICS !== "1" || !nativeServicesAllowed(request, env)) return;
  const url = env.PORTFOLIO_AI_ANALYTICS_SUPABASE_URL;
  const key = env.PORTFOLIO_AI_ANALYTICS_SUPABASE_SECRET_KEY;
  if (url?.trim() && key?.trim()) return { url, key };
}

export async function recordEvent(event: AnalyticsEvent, credentials: SupabaseCredentials): Promise<void> {
  try { await supabasePost(credentials, "/rest/v1/portfolio_ai_events", event); } catch { /* Analytics is best effort. */ }
}
