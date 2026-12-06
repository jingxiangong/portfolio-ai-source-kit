import "server-only";

import { supabaseConnectionConfigured, supabasePost } from "../portfolio-chat/supabase";
import { productionServicesAllowed } from "../portfolio-chat/runtime-policy";

export type HostedQuestionLog = {
  created_at: string;
  question: string;
  answer: string | null;
  page_path: string | null;
  answer_status: "answered" | "excerpt_fallback" | "insufficient" | "error";
};

function questionLogConnection() {
  return {
    url: process.env.PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_URL?.trim(),
    key: process.env.PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_SECRET_KEY?.trim(),
  };
}

export function hostedQuestionLogEnabled() {
  const env = process.env;
  if (!productionServicesAllowed(env) || env.PORTFOLIO_HOSTED_QUESTION_LOG !== "1") return false;
  return supabaseConnectionConfigured(questionLogConnection());
}

export function hostedQuestionLogStatus(): "off" | "incomplete" | "configured" {
  if (process.env.PORTFOLIO_HOSTED_QUESTION_LOG !== "1") return "off";
  return hostedQuestionLogEnabled() ? "configured" : "incomplete";
}

export function maskLogText(value: string, maxLength: number) {
  return value.normalize("NFKC")
    .replace(/[\u0000\u200b-\u200d\u2060\ufeff]/gu, "")
    .replace(/\bpostgres(?:ql)?:\/\/[^\s<>"'\x60]+/giu, "[redacted]")
    .replace(/\b(?:Bearer[ \t]+[\w.-]{8,}|eyJ[\w-]+\.[\w-]+\.[\w-]+|(?:sk-|sb_secret_|gh[pousr]_|github_pat_)[\w-]{8,})/giu, "[redacted]")
    .replace(/[\p{L}\p{N}.!#$%&'*+/=?^_`{|}~-]{1,64}@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu, "[redacted]")
    .replace(/(?<!\d)\+?\(?\d[\d ().-]{6,}\d(?!\d)/gu, value => value.replace(/\D/gu, "").length >= 9 ? "[redacted]" : value)
    .trim().slice(0, maxLength).toWellFormed();
}

export function prepareHostedQuestionLog(input: string, pagePath: string | null): HostedQuestionLog | undefined {
  if (!hostedQuestionLogEnabled()) return undefined;
  const question = maskLogText(input, 2_000);
  if (!question) return undefined;
  return {
    created_at: new Date().toISOString(),
    question,
    answer: null,
    page_path: pagePath,
    answer_status: "error",
  };
}

export async function writeHostedQuestionLog(event: HostedQuestionLog) {
  const env = questionLogConnection();
  try {
    const endpoint = "/rest/v1/portfolio_ai_question_log";
    const response = await supabasePost(env, endpoint, event);
    if (response.ok) return;
    if (response.status === 400) {
      const error: { code?: unknown; message?: unknown } | null = await response.json();
      if ((error?.code === "PGRST204" || error?.code === "42703") &&
          typeof error.message === "string" && /\banswer\b/u.test(error.message)) {
        // The old schema rejected the insert before writing a row.
        const { answer, ...questionOnly } = event;
        if ((await supabasePost(env, endpoint, questionOnly)).ok) {
          console.warn("Portfolio AI saved the question only. Apply the Hosted answer log migration to save replies.");
          return;
        }
      }
    }
  } catch { /* The reply has already been sent. */ }
  console.warn("Portfolio AI could not save a question record. Check the Hosted question log configuration.");
}
