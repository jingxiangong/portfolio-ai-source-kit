import "server-only";

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parsePortfolioCorpus } from "../knowledge/corpus";
import { hostedPathExcluded, hostedPortfolioOrigin, hostedSourceSelection } from "../knowledge/hosted-origin";
import { b2PublicCorpus } from "../portfolio-chat/b2";
import { retrievalMode } from "../portfolio-chat/embedding-model.mjs";
import { defaultPortfolioChatConfig, sourcePath } from "../portfolio-chat/engine-config";
import { createModelReply } from "../portfolio-chat/source-reply";
import { hostedModelQuotaBackend, productionServicesAllowed } from "../portfolio-chat/runtime-policy";
import { supabaseQuotaStatus } from "../portfolio-chat/supabase";
import { loadHostedModelEnvironment } from "./model-env.mjs";
import { hostedPostgresQuotaStatus } from "./postgres-quota";
import { hostedQuestionLogStatus } from "./question-log";
import { parseHostedRecommendations } from "./recommendations";

export type HostedModelStatus = "off" | "not-configured" | "configured";
export type HostedSetupModel = ReturnType<typeof createModelReply>["modelDetails"];
export type HostedSetupConnections = {
  modelQuotaBackend: ReturnType<typeof hostedModelQuotaBackend>;
  supabaseQuotaStatus: ReturnType<typeof supabaseQuotaStatus>;
  postgresQuotaStatus: ReturnType<typeof hostedPostgresQuotaStatus>;
  questionLoggingStatus: ReturnType<typeof hostedQuestionLogStatus>;
};

async function loadHostedAssistant() {
  if (process.env.PORTFOLIO_HOSTED_ENABLED === "0") throw new Error("The Hosted assistant is disabled");
  const artifact = join(process.cwd(), ".portfolio-knowledge", "hosted.json");
  const snapshot = await readFile(artifact);
  const stored = JSON.parse(snapshot.toString("utf8")) as {
    origin?: unknown; selection?: unknown; corpus?: unknown; builtAt?: unknown; recommendations?: unknown;
  };
  const origin = hostedPortfolioOrigin(process.env.PORTFOLIO_SITE_ORIGIN);
  const { paths, excludePaths, selection } = hostedSourceSelection(process.env);
  if (stored.origin !== origin || stored.selection !== selection) throw new Error("Hosted corpus does not match the deployment");

  const corpus = b2PublicCorpus(parsePortfolioCorpus(stored.corpus), "hosted");
  const recommendations = parseHostedRecommendations(stored.recommendations, corpus);
  if (!corpus.chunks.length) throw new Error("The hosted corpus has no eligible passages");
  if ((paths.length && (corpus.pages.length !== paths.length || corpus.pages.some(page => !paths.includes(page.url)))) ||
      corpus.pages.some(page => hostedPathExcluded(page.url, excludePaths))) {
    throw new Error("Hosted corpus does not match the approved pages");
  }

  const retrieval = retrievalMode(process.env, "keyword");
  const ownerName = process.env.PORTFOLIO_HOSTED_OWNER_NAME?.trim();
  const profilePath = process.env.PORTFOLIO_HOSTED_PROFILE_PATH?.trim();
  if (ownerName && (ownerName.length > 120 || /[\p{Cc}]/u.test(ownerName))) {
    throw new Error("Set PORTFOLIO_HOSTED_OWNER_NAME to the publicly displayed name");
  }
  if (profilePath && !corpus.pages.some(page => page.kind === "page" && !page.projectId && sourcePath(page.url) === profilePath)) {
    throw new Error("Set PORTFOLIO_HOSTED_PROFILE_PATH to an approved public profile path");
  }
  const config = {
    ...defaultPortfolioChatConfig,
    ...(ownerName ? { ownerName } : {}),
    ...(profilePath ? { profilePath } : {}),
    retrievalMode: retrieval,
  };
  let modelStatus: HostedModelStatus = process.env.PORTFOLIO_HOSTED_MODEL === "1" ? "not-configured" : "off";
  let model;
  if (productionServicesAllowed(process.env)) {
    try {
      const env = await loadHostedModelEnvironment();
      modelStatus = "off";
      if (env.PORTFOLIO_HOSTED_MODEL === "1") {
        model = createModelReply(corpus, { ...env, QWEN_JSON_MODE: env.QWEN_JSON_MODE ?? "object" }, config);
        modelStatus = "configured";
      }
    } catch {
      modelStatus = "not-configured";
      console.warn("Portfolio AI will use excerpts. Check the hosted model configuration.");
    }
  }
  const connections: HostedSetupConnections = {
    modelQuotaBackend: hostedModelQuotaBackend(process.env),
    supabaseQuotaStatus: supabaseQuotaStatus(process.env),
    postgresQuotaStatus: hostedPostgresQuotaStatus(process.env),
    questionLoggingStatus: hostedQuestionLogStatus(),
  };
  const builtAt = typeof stored.builtAt === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u.test(stored.builtAt) &&
    Number.isFinite(Date.parse(stored.builtAt)) ? stored.builtAt : undefined;
  return { origin, corpus, config, retrieval, model, modelStatus, connections, snapshotBytes: snapshot.byteLength, builtAt, recommendations };
}

let assistant: ReturnType<typeof loadHostedAssistant> | undefined;

export function getHostedAssistant() {
  assistant ??= loadHostedAssistant().catch(error => {
    assistant = undefined;
    throw error;
  });
  return assistant;
}
