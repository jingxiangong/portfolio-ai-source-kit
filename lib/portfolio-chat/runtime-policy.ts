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
