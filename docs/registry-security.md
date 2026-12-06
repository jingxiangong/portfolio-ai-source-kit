# Security and deployment

Keep model keys, Supabase server credentials, `.env.local`, generated corpora and build output out of Git and browser bundles. Start from `.portfolio-ai/templates/.env.example` and test cited excerpts on loopback with `PORTFOLIO_AI_LOCAL_DEV=1` and the included dev server. Keep the approved-source manifest limited to public material and mark private paths as protected.

For generated replies, set `PORTFOLIO_AI_MODEL_ENABLED=1` in the intended runtime. Select `PORTFOLIO_AI_PROVIDER=qwen` or `openai` and set `QWEN_API_KEY` or `OPENAI_API_KEY` respectively. The default Qwen endpoint is in Singapore. Use the matching regional `QWEN_BASE_URL` for a key from another region. The app limits calls per process. Without shared quota, these limits reset when a process restarts and there is no app-level daily spend cap.

For optional shared quota, apply `202611100001_portfolio_ai_analytics.sql`, `202611290001_portfolio_ai_quota_grants.sql`, and `202611300001_portfolio_ai_analytics_rename.sql` in order on the Supabase project. Set `PORTFOLIO_AI_QUOTA_SUPABASE_URL` and `PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY` together with the request and spend limits. The server calls `portfolio_ai_reserve_quota` before calling the model. Analytics uses `portfolio_ai_events` with separate `PORTFOLIO_AI_ANALYTICS_SUPABASE_*` credentials and omits raw questions and answers.

For an existing database, apply `202611290001_portfolio_ai_quota_grants.sql` if it is pending, then apply `202611300001_portfolio_ai_analytics_rename.sql` before deploying the updated server. The rename preserves existing rows, counters and permissions. Use the same migration order in a separate analytics project if you have one.

Public access is disabled by default. Before enabling it, configure your exact HTTPS origin and request limits. Leave production credentials out of Preview. Native Preview serves excerpts without writes or model calls. Enable and verify platform Deployment Protection before sharing its URL. For a self-hosted production runtime, set `PORTFOLIO_AI_DEPLOYMENT=production` to allow the external services you opted into.

For the full instructions, open the source repository recorded during installation at the selected ref and read `docs/security.md` and `docs/evaluation.md`.
