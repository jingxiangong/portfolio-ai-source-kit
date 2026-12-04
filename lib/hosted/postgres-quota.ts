import "server-only";
import postgres from "postgres";
import { quotaReservation } from "../portfolio-chat/supabase";

let connection: ReturnType<typeof postgres> | undefined;

export function hostedQuotaDatabaseUrl(value: string) {
  const url = new URL(value);
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname || !url.username || !url.password ||
      !/^\/[a-zA-Z0-9_-]+$/u.test(url.pathname) || url.search || url.hash ||
      /^(?:postgres|service_role|supabase_admin)(?:\.|$)/iu.test(decodeURIComponent(url.username))) {
    throw new Error("Hosted quota requires a dedicated PostgreSQL login and a TLS connection");
  }
  return url.href;
}

export async function reserveHostedPostgresQuota(env: NodeJS.ProcessEnv) {
  const { minute, day, budget, reservation } = quotaReservation(env);
  const url = hostedQuotaDatabaseUrl(env.PORTFOLIO_HOSTED_QUOTA_DATABASE_URL ?? "");
  const ca = env.PORTFOLIO_HOSTED_QUOTA_DATABASE_CA?.trim();
  connection ??= postgres(url, {
    ssl: { rejectUnauthorized: true, ...(ca && { ca }) },
    prepare: false,
    max: 1,
    connect_timeout: 4,
    idle_timeout: 15,
    connection: { statement_timeout: 2500 },
  });
  const [row] = await connection<{ allowed: boolean }[]>`
    select public.portfolio_ai_reserve_quota(${minute}::integer, ${day}::integer,
      ${budget}::numeric, ${reservation}::numeric) as allowed
  `;
  if (typeof row?.allowed !== "boolean") throw new Error("Invalid quota response");
  return row.allowed;
}
