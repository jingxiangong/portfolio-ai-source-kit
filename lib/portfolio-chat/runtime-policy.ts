import { isLocalDevRequest } from "./local-access";

type Environment = Record<string, string | undefined>;

/** Match the hosting environment before allowing any model or database calls. */
export function isVercelRuntime(env: Environment): boolean {
  return Boolean(env.VERCEL || env.VERCEL_ENV || env.VERCEL_TARGET_ENV || env.VERCEL_URL || env.VERCEL_DEPLOYMENT_ID);
}

export function productionServicesAllowed(env: Environment): boolean {
  if (env.NODE_ENV !== "production") return false;
  if (isVercelRuntime(env)) {
    return env.VERCEL_ENV === "production" && (!env.VERCEL_TARGET_ENV || env.VERCEL_TARGET_ENV === "production");
  }
  return env.PORTFOLIO_AI_DEPLOYMENT === "production";
}

export function nativeServicesAllowed(request: Request, env: Environment): boolean {
  return productionServicesAllowed(env) || (!isVercelRuntime(env) && isLocalDevRequest(request, env));
}

export function modelQuotaBackend(env: Environment): "local" | "supabase" | "vercel" | "invalid" {
  const backend = env.PORTFOLIO_AI_QUOTA_BACKEND?.trim();
  if (backend === "local" || backend === "supabase" || backend === "vercel") return backend;
  if (backend) return "invalid";
  return env.PORTFOLIO_AI_QUOTA_SUPABASE_URL || env.PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY ? "supabase" : "local";
}

export function hostedModelQuotaBackend(env: Environment): ReturnType<typeof modelQuotaBackend> | "postgres" {
  const selected = env.PORTFOLIO_AI_QUOTA_BACKEND?.trim();
  const hasPostgres = env.PORTFOLIO_HOSTED_QUOTA_DATABASE_URL !== undefined;
  if (selected === "postgres" || (!selected && hasPostgres)) {
    return env.PORTFOLIO_AI_QUOTA_SUPABASE_URL || env.PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY ? "invalid" : "postgres";
  }
  if (selected === "supabase" && hasPostgres) return "invalid";
  return modelQuotaBackend(env);
}
