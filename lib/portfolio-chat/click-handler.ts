import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";
import { loadPortfolioCorpus } from "../portfolio-knowledge";
import { b2PublicCorpus, parsePageContext } from "./b2";
import type { PortfolioChatConfig } from "./engine-config";
import { isLocalDevRequest } from "./local-access";
import { existingAnalyticsSessionId, validPublicOrigin } from "./session";
import { nativeAnalyticsConnection, recordEvent } from "./supabase";
import { readPortfolioRequest } from "./request-body";
import { createRequestLimiter } from "./request-limits";

export function createPortfolioClickHandler(config: PortfolioChatConfig) {
  const enterRequest = createRequestLimiter(60, 2);
  return async function POST(request: Request) {
    if (!isLocalDevRequest(request, process.env) && !validPublicOrigin(request, process.env, config)) return new Response(null, { status: 401 });
    const analytics = nativeAnalyticsConnection(request, process.env);
    if (!analytics) return new Response(null, { status: 204 });
    const sessionId = existingAnalyticsSessionId(request, config.sessionCookieName);
    if (!sessionId) return new Response(null, { status: 204 });

    const release = enterRequest();
    if (!release) return new Response(null, { status: 429 });
    try {
      let body: Record<string, unknown>;
      try {
        const value = await readPortfolioRequest(request, 2048);
        if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid event body");
        body = value as Record<string, unknown>;
      } catch {
        return new Response(null, { status: 400 });
      }
      const { projectId, url, pageContext } = body;
      if (Object.keys(body).some(key => !["projectId", "url", "pageContext"].includes(key)) ||
          typeof projectId !== "string" || typeof url !== "string" || url.length > 500) {
        return new Response(null, { status: 400 });
      }
      const corpus = b2PublicCorpus(await loadPortfolioCorpus(), (await readFile(path.join(process.cwd(), ".next", "BUILD_ID"), "utf8")).trim(), config);
      const page = parsePageContext(pageContext, corpus, config);
      const projects = corpus.caseStudies.filter(project => project.projectId === projectId);
      if (!projects.length) return new Response(null, { status: 400 });
      const validTarget = projects.some(project => project.url === url) || (
        corpus.chunks.some(chunk => chunk.projectId === projectId && chunk.sectionId && chunk.sourceUrl === url) &&
        corpus.pages.some(source => source.url === url.split("#")[0])
      );
      if (!validTarget) return new Response(null, { status: 400 });
      await recordEvent({ session_id: sessionId, event_type: "recommendation_click", page_path: page?.path ?? "/", project_id: projectId }, analytics);
    } catch { /* Analytics must not affect navigation. */ }
    finally { release(); }
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  };
}
