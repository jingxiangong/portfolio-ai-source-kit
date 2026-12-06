import type { NextConfig } from "next";
import { hostedModelEnvFile } from "./lib/hosted/model-env.mjs";
import { embeddingTrace, retrievalMode } from "./lib/portfolio-chat/embedding-model.mjs";

const mode = retrievalMode(process.env, "keyword");
const { includes, excludes } = embeddingTrace(mode);
const tokenizerPackage = "@huggingface/tokenizers";
const hybridRuntimeFiles = [
  `./node_modules/${tokenizerPackage}/package.json`,
  `./node_modules/${tokenizerPackage}/dist/tokenizers.{cjs,mjs}`,
  "./node_modules/onnxruntime-node/{package.json,dist/*.js}",
  "./node_modules/onnxruntime-common/{package.json,dist/{cjs,esm}/**/*.js}",
];

const config: NextConfig = {
  serverExternalPackages: [tokenizerPackage],
  outputFileTracingIncludes: {
    "/**": [
      "./.portfolio-knowledge/hosted.json",
      "./components/portfolio-chat/widget/**/*",
      "./components/portfolio-chat/portfolio-chat-panel.module.css",
      "./node_modules/next/dist/next-devtools/server/font/geist-latin.woff2",
      ...includes,
      ...(mode === "hybrid" ? hybridRuntimeFiles : []),
    ],
  },
  outputFileTracingExcludes: { "/**": [...excludes, "./" + hostedModelEnvFile] },
};

export default config;
