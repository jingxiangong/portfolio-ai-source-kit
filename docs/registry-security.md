# Security and deployment

Keep model keys, Supabase server credentials, `.env.local`, generated corpora and build output out of Git and browser bundles. Start from `.portfolio-ai/templates/.env.example` and test cited excerpts on loopback with `PORTFOLIO_AI_LOCAL_DEV=1` and the included dev server. Keep the approved-source manifest limited to public material and mark private paths as protected.

For generated replies, set `PORTFOLIO_AI_MODEL_ENABLED=1` in the intended runtime. On a new Supabase project apply `202611100001_vincent_ai_analytics.sql` first, then `202611290001_portfolio_ai_quota_grants.sql`. Set `PORTFOLIO_AI_QUOTA_SUPABASE_URL` and `PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY` together with the request and spend limits. Existing installations with the schema need the grants migration and the scoped environment variables. The server reserves quota before calling the model. Analytics needs separate `PORTFOLIO_AI_ANALYTICS_SUPABASE_*` credentials and omits raw questions and answers.

Public access is disabled by default. Before enabling it, configure your exact HTTPS origin and request limits. Leave production credentials out of Preview. Native Preview serves excerpts without writes or model calls. Enable and verify platform Deployment Protection before sharing its URL. For a self-hosted production runtime, set `PORTFOLIO_AI_DEPLOYMENT=production` to allow the external services you opted into.

For the full instructions, open the source repository recorded during installation at the selected ref and read `docs/security.md` and `docs/evaluation.md`.
