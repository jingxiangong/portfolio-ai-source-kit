import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { assertHostedModelBuildEnvironment } from "../../lib/hosted/model-env.mjs";
import { parseHostedRecommendations } from "../../lib/hosted/recommendations";
import { buildKnowledgeCorpus, knowledgePath } from "../../lib/knowledge/contract";
import { hostedPortfolioOrigin, hostedSourceSelection } from "../../lib/knowledge/hosted-origin";
import { capturePublishedSource, captureSiteSource, verifyInBrowser } from "../../lib/knowledge/rendered";
import { prepareEmbeddingModel, retrievalMode } from "../../lib/portfolio-chat/embedding-model.mjs";
import { embeddingProvider, indexPortfolioCorpus } from "../../lib/portfolio-chat/embeddings";
import { buildDiscoveredCorpus } from "./discover-sources.mts";
import { hostedResourceLoader, launchHostedPortfolioBrowser } from "./hosted-resource.mts";
import { loadKnowledgeSources, type DeclaredSource } from "./source-plan";
import { printIndexedSources } from "./source-report";

await assertHostedModelBuildEnvironment();
const localConfig = await readFile(".env.local", "utf8").catch((error: NodeJS.ErrnoException) => {
  if (error.code !== "ENOENT") throw error;
  return "";
});
const localValues = parseEnv(localConfig);
for (const key of ["PORTFOLIO_SITE_ORIGIN", "PORTFOLIO_KNOWLEDGE_CONFIG", "PORTFOLIO_SOURCE_PATHS", "PORTFOLIO_SOURCE_EXCLUDE_PATHS", "PORTFOLIO_RETRIEVAL_MODE"]) {
  if (process.env[key] === undefined && localValues[key] !== undefined) process.env[key] = localValues[key];
}

const origin = hostedPortfolioOrigin(process.env.PORTFOLIO_SITE_ORIGIN);
const { manifest, paths, excludePaths, selection } = hostedSourceSelection(process.env);
const mode = retrievalMode(process.env, "keyword");
const declared = manifest ? (await import(pathToFileURL(resolve(manifest)).href)).default : undefined;
for (const path of paths) knowledgePath(path);

async function captureCorpus() {
  const loadResource = await hostedResourceLoader(origin);
  const browser = await launchHostedPortfolioBrowser();
  try {
    if (!manifest && !paths.length) {
      const { corpus, report } = await buildDiscoveredCorpus(browser, origin, loadResource, excludePaths);
      if (report.limitReached) console.log("Automatic discovery reached its scan limit. Use explicit paths to choose a different set.");
      return corpus;
    }
    const sources = manifest
      ? await loadKnowledgeSources(declared?.sources as DeclaredSource[],
        process.cwd(), page => capturePublishedSource(browser, origin, page, "hosted", loadResource),
        url => captureSiteSource(browser, origin, url, "hosted", loadResource))
      : [];
    for (const path of paths) {
      try {
        await loadResource(origin + path);
        sources.push(await captureSiteSource(browser, origin, path, "hosted", loadResource));
      } catch (error) { throw new Error(`Could not capture the approved source ${path}`, { cause: error }); }
    }
    return await buildKnowledgeCorpus(sources, "hosted", verifyInBrowser(browser, origin, "hosted", loadResource));
  } finally {
    await browser.close();
  }
}

const verified = await captureCorpus();
const recommendations = parseHostedRecommendations(declared?.recommendations, verified);
await prepareEmbeddingModel(process.cwd(), mode);
const corpus = await indexPortfolioCorpus(verified, embeddingProvider(undefined, mode));
const directory = join(process.cwd(), ".portfolio-knowledge");
const temporary = join(directory, `hosted.${randomUUID()}.tmp`);
const snapshot = JSON.stringify({ origin, selection, builtAt: new Date().toISOString(), corpus, recommendations }) + "\n";
await mkdir(directory, { recursive: true });
try {
  await writeFile(temporary, snapshot, { flag: "wx" });
  await rename(temporary, join(directory, "hosted.json"));
} finally {
  await unlink(temporary).catch(error => { if (error.code !== "ENOENT") throw error; });
}
const sizeKiB = (Buffer.byteLength(snapshot) / 1024).toFixed(1);
console.log(`Hosted knowledge built from ${corpus.pages.length} public pages and ${corpus.chunks.length} passages (${sizeKiB} KiB).`);
printIndexedSources(corpus, origin);
