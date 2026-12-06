import "server-only";

import { checkRateLimit } from "@vercel/firewall";
import { after } from "next/server";
import { hostedPortfolioOrigin } from "../knowledge/hosted-origin";
import { resolveGuardianReply } from "../portfolio-chat/guardian";
import { resolveResponseLanguage } from "../portfolio-chat/language";
import { readPortfolioRequest } from "../portfolio-chat/request-body";
import { createModelRequestLimiter, createRequestLimiter } from "../portfolio-chat/request-limits";
import { excerptReply, validateWidgetQuestion, widgetFollowUpReply, widgetResponse } from "../portfolio-chat/source-reply";
import { reserveQuota } from "../portfolio-chat/supabase";
import { hostedModelQuotaBackend, productionServicesAllowed } from "../portfolio-chat/runtime-policy";
import { RequestTiming } from "../portfolio-chat/timing";
import { readWidgetAsset, widgetAssets, widgetFramePolicy } from "../portfolio-chat/widget-assets";
import { hostedQuestionLogEnabled, maskLogText, prepareHostedQuestionLog, writeHostedQuestionLog, type HostedQuestionLog } from "./question-log";
import { getHostedAssistant } from "./runtime";
import { hostedDiscoveryReply } from "./recommendations";
import { reserveHostedPostgresQuota } from "./postgres-quota";
import { getSetupPage, renderSetup, setupContentPolicy, setupDeploymentOrigin, type SetupPage } from "./setup";

const enterHostedRequest = createRequestLimiter(60, 2);
const enterHostedModelRequest = createModelRequestLimiter();
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
const setupHeaders = {
  ...headers,
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": setupContentPolicy,
  "X-Robots-Tag": "noindex, nofollow",
};

async function serveHostedSetup(request: Request, page: SetupPage) {
  try {
    const deploymentOrigin = setupDeploymentOrigin(request);
    const { origin, corpus, model, modelStatus, connections, retrieval, snapshotBytes, builtAt } = await getHostedAssistant();
    const status = {
      deploymentOrigin, origin, snapshotBytes, retrieval, builtAt,
      paths: corpus.pages.map(page => page.url),
      pageTitles: Object.fromEntries(corpus.pages.map(page => [page.url, page.title])),
      passages: corpus.chunks.length,
      modelStatus,
      modelDetails: model?.modelDetails,
      connections,
    };
    return new Response(renderSetup(status, page, new URL(request.url).searchParams.get("provider")), { headers: setupHeaders });
  } catch {
    return new Response(renderSetup(undefined, page), { status: 503, headers: setupHeaders });
  }
}

async function reserveHostedModelQuota() {
  const backend = hostedModelQuotaBackend(process.env);
  if (backend === "local") return true;
  if (backend === "postgres") return reserveHostedPostgresQuota(process.env);
  if (backend === "supabase") return reserveQuota(process.env);
  if (backend !== "vercel") throw new Error("Invalid Hosted model quota backend");

  // The generated deployment URL can require Vercel authentication even in production.
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (process.env.VERCEL !== "1" || process.env.VERCEL_ENV !== "production" || process.env.NODE_ENV !== "production" ||
      !host || !/^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/u.test(host)) throw new Error("Hosted model quota is unavailable");

  const { rateLimited, error } = await checkRateLimit("portfolio-ai-qwen", {
    headers: { host },
    rateLimitKey: "portfolio-ai-qwen",
    timeout: 2_000,
  });
  if (error !== undefined) throw new Error("Hosted model quota is unavailable");
  return rateLimited === false;
}

export async function serveHostedAsset(request: Request) {
  const path = new URL(request.url).pathname;
  const setupPage = getSetupPage(path);
  if (setupPage) return serveHostedSetup(request, setupPage);
  const asset = widgetAssets.get(path);
  if (!asset) return new Response("Not found", { status: 404, headers });
  try {
    let config;
    if (path === "/" || path === "/embed.js") {
      const { origin, corpus } = await getHostedAssistant();
      config = { origin, paths: corpus.pages.map(page => page.url), questionLogEnabled: hostedQuestionLogEnabled() };
    }
    const body = await readWidgetAsset(process.cwd(), path, config);
    return new Response(typeof body === "string" || !body ? body : new Uint8Array(body), { headers: {
      ...headers,
      ...(!config && { "Cache-Control": "public, max-age=300, s-maxage=300" }),
      "Content-Type": asset.type,
      ...(path === "/" && config && { "Content-Security-Policy": widgetFramePolicy(config.origin) }),
      ...(path === "/widget/geist.woff2" && { "Access-Control-Allow-Origin": hostedPortfolioOrigin(process.env.PORTFOLIO_SITE_ORIGIN) }),
    } });
  } catch {
    return new Response("Portfolio AI is unavailable.", { status: 503, headers });
  }
}

export async function answerHostedQuestion(request: Request) {
  if (new URL(request.url).pathname !== "/api/preview") return new Response("Not found", { status: 404, headers });
  // Next can build request.url with an internal hostname behind a reverse proxy.
  const host = request.headers.get("Host");
  const requestOrigin = request.headers.get("Origin");
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  const local = host && /^127\.0\.0\.1:\d+$/u.test(host);
  const sameOrigin = host && (requestOrigin === `https://${host}` || (local && requestOrigin === `http://${host}`));
  if (!sameOrigin || fetchSite !== "same-origin") {
    console.warn(JSON.stringify({
      event: "portfolio_ai_hosted_request_rejected",
      origin: requestOrigin === null ? "missing" : requestOrigin === "null" ? "null" : sameOrigin ? "match" : "mismatch",
      fetchSite: fetchSite === null ? "missing" : fetchSite === "same-origin" ? "same-origin" : "invalid",
    }));
    return Response.json({ error: "Open the portfolio chat before asking a question." }, { status: 403, headers });
  }
  const timing = new RequestTiming(process.env.PORTFOLIO_AI_TIMING === "1");
  const release = enterHostedRequest();
  if (!release) {
    timing.finish({ httpStatus: 429 });
    return Response.json({ error: "The request limit has been reached. Try again later." }, { status: 429, headers });
  }
  let httpStatus = 503;
  let answerStatus: HostedQuestionLog["answer_status"] | undefined;
  let modelUnavailable = false;
  let questionLog: HostedQuestionLog | undefined;
  try {
    let body;
    try {
      body = await readPortfolioRequest(request, 16000);
    } catch {
      httpStatus = 400;
      return Response.json({ error: "Enter a question of up to 2,000 characters." }, { status: 400, headers });
    }
    const { origin, corpus, config, model, modelStatus, recommendations } = await timing.measure("knowledge", getHostedAssistant);
    let question;
    try { question = validateWidgetQuestion(body, corpus); }
    catch {
      httpStatus = 400;
      return Response.json({ error: "Enter a question or select verified public text." }, { status: 400, headers });
    }
    const { messages, page, quote, followUp } = question;
    questionLog = prepareHostedQuestionLog(messages.at(-1)!.content, page?.path ?? null);
    const pageLanguage = page?.lang ?? (page && corpus.pages.find(source => source.url === page.path || source.url === page.path + "/")?.language);
    const language = resolveResponseLanguage(messages, pageLanguage ?? corpus.pages[0]?.language);
    request.signal.throwIfAborted();
    if (followUp) timing.answer("excerpt");
    modelUnavailable = !followUp && modelStatus === "not-configured" && productionServicesAllowed(process.env);
    const latestQuestion = messages.at(-1)!.content;
    const discovery = !followUp && !quote && !resolveGuardianReply(latestQuestion, language)
      ? hostedDiscoveryReply(corpus, latestQuestion, language, recommendations, config)
      : null;
    if (discovery) timing.answer("direct");
    const result = followUp ? widgetFollowUpReply(corpus, followUp) : discovery ?? (model
      ? await model(messages, language, quote, {
        page, signal: request.signal, enterModel: enterHostedModelRequest,
        reserve: reserveHostedModelQuota, fallbackToExcerpt: true, timing,
      })
      : await excerptReply(corpus, messages, language, quote, page, timing, config));
    const payload = {
      ...widgetResponse(result, origin, followUp ? undefined : {
        corpus, language, messages, config, followUpPage: discovery?.recommendationGroups[0]?.items[0].url,
      }),
      ...(discovery && { recommendationGroups: discovery.recommendationGroups }),
    };
    const response = Response.json(payload, { headers });
    answerStatus = "excerptFallback" in result && result.excerptFallback ? "excerpt_fallback" :
      "insufficient" in result && result.insufficient ? "insufficient" : "answered";
    if (questionLog) {
      questionLog.answer_status = answerStatus;
      const answer = payload.answerParts?.map(part => typeof part === "string" ? part : part.text).join("") ?? payload.answer;
      questionLog.answer = maskLogText(answer, 8_000) || null;
    }
    httpStatus = response.status;
    return response;
  } catch {
    return Response.json({ error: "Portfolio AI could not answer this question." }, { status: 503, headers });
  } finally {
    release();
    timing.finish({ httpStatus, answerStatus: answerStatus ?? (httpStatus === 503 ? "error" : undefined), modelUnavailable });
    const event = questionLog;
    if (event) after(() => writeHostedQuestionLog(event));
  }
}
