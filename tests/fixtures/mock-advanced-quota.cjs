const assert = require("node:assert/strict");
const { appendFileSync } = require("node:fs");

globalThis.fetch = async (url, options) => {
  const key = process.env.PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY.trim();
  assert.equal(url.origin, new URL(process.env.PORTFOLIO_AI_QUOTA_SUPABASE_URL).origin);
  assert.equal(url.pathname, "/rest/v1/rpc/portfolio_ai_reserve_quota");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    p_minute_limit: "0", p_daily_limit: "1", p_daily_budget_usd: "1", p_request_reservation_usd: "0.01",
  });
  assert.equal(options.method, "GET");
  assert.equal(options.redirect, "error");
  assert.ok(options.signal instanceof AbortSignal);
  assert.equal(options.headers.apikey, key);
  assert.equal(options.headers.Authorization, key.startsWith("eyJ") ? `Bearer ${key}` : undefined);
  assert.equal(options.body, undefined);
  appendFileSync("quota-probe", `${options.method} ${url.pathname}\n`);
  if (process.env.MOCK_QUOTA_UNAVAILABLE === "1") throw new Error(`Unexpected response for ${key}`);
  const payload = process.env.MOCK_QUOTA_RESPONSE ?? JSON.stringify({ code: "P0001", message: "Invalid quota configuration" });
  return new Response(payload, { status: Number(process.env.MOCK_QUOTA_STATUS ?? 400) });
};
