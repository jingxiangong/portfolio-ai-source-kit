import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, lstat, readFile, realpath, stat } from "node:fs/promises";
import { delimiter, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const githubRepository = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?\/[A-Za-z0-9_.-]{1,100}$/u;
const publicOrigin = /^https:\/\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\.)+[a-z]{2,63}\/?$/iu;
const vercelOrigin = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/u;
const projectId = /^prj_[a-z0-9]+$/iu;
const organizationId = /^[a-z0-9][a-z0-9_-]{0,127}$/iu;
const maxSetupBytes = 128 * 1024;

export function validRepository(value) {
  return typeof value === "string" && githubRepository.test(value) && !/\/(?:\.|\.\.)$/u.test(value);
}

export function normalizeRepository(value) {
  if (!validRepository(value)) throw new Error("Enter the GitHub.com repository as owner/repo.");
  return value;
}

export function repositoryFromGitRemote(remote) {
  const match = /^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com(?::22)?\/|git@github\.com:)([\w.-]+\/[\w.-]+)\/?$/iu.exec(remote);
  const name = match?.[1].replace(/\.git$/iu, "");
  return validRepository(name) ? name : undefined;
}

function normalizeHttpsOrigin(value, label) {
  if (typeof value !== "string" || !publicOrigin.test(value.trim())) {
    throw new Error(`Enter ${label} as a public HTTPS address without a path, port, query, or fragment.`);
  }
  return new URL(value.trim()).origin;
}

export function normalizePortfolioOrigin(value) {
  return normalizeHttpsOrigin(value, "the portfolio website");
}

export function normalizeSupabaseUrl(value) {
  if (typeof value !== "string" || !/^https:\/\/[a-z0-9]+(?:-[a-z0-9]+)*\.supabase\.co\/?$/u.test(value.trim())) {
    throw new Error("Enter the quota project's HTTPS Supabase API URL, such as https://project-ref.supabase.co.");
  }
  return new URL(value.trim()).origin;
}

export function validAssistantProjectId(value) {
  return typeof value === "string" && value.length <= 128 && projectId.test(value);
}

export function validAssistantOrgId(value) {
  return typeof value === "string" && organizationId.test(value);
}

export async function resolveSetupExecutable(name, env = process.env) {
  if (typeof name !== "string" || !/^[a-z][a-z0-9-]*$/iu.test(name)) throw new Error("Enter a supported setup executable name.");
  const windows = process.platform === "win32";
  const pathName = windows ? Object.keys(env).sort().find(key => key.toUpperCase() === "PATH") : "PATH";
  const filename = windows ? name + ".exe" : name;
  const path = pathName && env[pathName];
  for (const entry of (path ?? "").split(delimiter)) {
    const directory = entry.trim().replace(/^(["'])(.*)\1$/u, "$2");
    // A Windows root-relative path still depends on the checkout's current drive.
    if (!isAbsolute(directory) || (windows && !/^(?:[a-z]:[\\/]|[\\/]{2}[^\\/])/iu.test(directory))) continue;
    const file = join(directory, filename);
    try {
      if (!(await stat(file)).isFile()) continue;
      await access(file, constants.X_OK);
      return file;
    } catch {
      // This PATH entry does not contain an available executable.
    }
  }
}

export async function runLocalGit(args, cwd) {
  // A selected checkout takes precedence over environment overrides of Git's repository or config.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/iu.test(name)));
  const git = await resolveSetupExecutable("git", env);
  if (!git) return undefined;
  try {
    const { stdout } = await exec(git, args, { cwd, env, timeout: 5_000, windowsHide: true });
    return stdout.replace(/\r?\n$/u, "");
  } catch (error) {
    if (error.code === "ENOENT" || error.code === 2 || error.code === 128) return undefined;
    throw new Error("Git could not read the selected checkout.");
  }
}

function isSameRepository(left, right) {
  return left.toLowerCase() === right.toLowerCase();
}

async function resolveDirectory(path, label) {
  try {
    const directory = await realpath(resolve(path));
    if ((await lstat(directory)).isDirectory()) return directory;
  } catch {
    // Only report the input's purpose. A pasted path can contain private text.
  }
  throw new Error(`Select an existing ${label} folder.`);
}

export async function localCheckoutRoot(path = process.cwd(), runGit = runLocalGit) {
  const directory = await resolveDirectory(path, "portfolio checkout");
  const discoveredRoot = await runGit(["rev-parse", "--show-toplevel"], directory);
  return discoveredRoot ? resolveDirectory(discoveredRoot, "portfolio checkout") : undefined;
}

async function repositoryAt(cwd, runGit) {
  const repoRoot = await localCheckoutRoot(cwd, runGit);
  if (!repoRoot) return {};
  const [fetchRemotes, pushRemotes] = await Promise.all([
    runGit(["remote", "get-url", "--all", "origin"], repoRoot),
    runGit(["remote", "get-url", "--push", "--all", "origin"], repoRoot),
  ]);
  const remotes = [fetchRemotes, pushRemotes].filter(Boolean).flatMap(urls => urls.split(/\r?\n/u));
  const [origin, ...otherRemotes] = remotes.map(repositoryFromGitRemote);
  if (remotes.length && (!origin || otherRemotes.some(remote => !remote || !isSameRepository(origin, remote)))) {
    throw new Error("Use a checkout whose origin fetch and push URLs point to the same GitHub.com repository without embedded credentials.");
  }
  return { repoRoot, origin };
}

async function lstatIfPresent(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw new Error("The local Vercel link could not be checked.");
  }
}

export async function readVercelLink(directory) {
  if (!directory) return undefined;
  const link = join(directory, ".vercel");
  const linkDirectory = await lstatIfPresent(link);
  if (!linkDirectory) return undefined;
  if (!linkDirectory.isDirectory()) throw new Error("Use a checkout with a local .vercel directory.");
  const path = join(link, "project.json");
  const linkFile = await lstatIfPresent(path);
  if (!linkFile) return undefined;
  if (!linkFile.isFile() || linkFile.size > 65_536) throw new Error("Use a checkout with a regular .vercel/project.json file.");

  let data;
  try {
    data = JSON.parse(await readFile(path, "utf8"));
  } catch {
    throw new Error("The local .vercel/project.json could not be read. Check the Vercel link or use your dashboard IDs.");
  }
  if (!validAssistantProjectId(data?.projectId) || !validAssistantOrgId(data?.orgId)) {
    throw new Error("The local Vercel link is missing valid project or team IDs.");
  }
  return { projectId: data.projectId, orgId: data.orgId };
}

function selectAssistantId(explicitValue, linkedValue, validator, label) {
  if (explicitValue === undefined) return linkedValue;
  if (!validator(explicitValue)) throw new Error(`Enter a valid Vercel assistant ${label} ID.`);
  if (linkedValue && explicitValue !== linkedValue) {
    throw new Error(`The supplied assistant ${label} ID conflicts with the selected checkout's Vercel link.`);
  }
  return explicitValue;
}

async function readSetupBody(response) {
  const body = response.body;
  if (!body) return;
  if (!response.ok || response.redirected || !/^text\/html(?:\s*;|$)/iu.test(response.headers.get("content-type") ?? "") ||
      Number(response.headers.get("content-length")) > maxSetupBytes) {
    await body.cancel();
    return;
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      length += value.byteLength;
      if (length > maxSetupBytes) {
        await reader.cancel();
        return;
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

function portfolioOriginFromSetup(html) {
  const page = html.replace(/<!--[\s\S]*?(?:-->|$)|<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$)/giu, "");
  const siteLine = /<p class="site-line">Using [\d,]+ pages? from <a href="([^"]+)">[^<]+<\/a><\/p>/gu;
  if (/<h1>Your assistant is ready to try<\/h1>/u.test(page)) {
    const values = [...page.matchAll(siteLine)];
    if (values.length === 1 && publicOrigin.test(values[0][1])) return normalizePortfolioOrigin(values[0][1]);
  }
  // Older releases expose the ready text and the model/retrieval fields without the site-line class.
  if (!page.includes("Your assistant is ready") || !page.includes("<dt>Retrieval</dt>") || !page.includes("<dt>Model</dt>")) return;
  const origins = new Set();
  for (const [, url] of page.matchAll(/<a\b[^<>]*?\shref="([^"<>]+)"/gu)) {
    if (publicOrigin.test(url)) origins.add(normalizePortfolioOrigin(url));
  }
  if (origins.size === 1) return origins.values().next().value;
}

async function detectPortfolioOrigin(assistantUrl, fetchSetup) {
  if (!vercelOrigin.test(assistantUrl)) return;
  try {
    const response = await fetchSetup(`${assistantUrl}/setup`, {
      method: "GET",
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: { accept: "text/html" },
      signal: AbortSignal.timeout(8_000),
    });
    const html = await readSetupBody(response);
    const origin = html && portfolioOriginFromSetup(html);
    if (origin && origin !== assistantUrl) return origin;
  } catch {
    // Protected, missing, or unreachable setup pages can be configured with an explicit portfolio URL.
  }
}

/** Read local Git/Vercel metadata and confirm the resulting repository with the signed-in GitHub CLI. */
export async function discoverTargets({ cwd, repository, assistantDirectory, portfolioOrigin, assistantUrl,
  assistantOrgId, assistantProjectId } = {}, { queryGitHub, runGit = runLocalGit, fetchSetup = globalThis.fetch } = {}) {
  const localDirectory = cwd === undefined && repository ? undefined : await resolveDirectory(cwd ?? process.cwd(), "portfolio checkout");
  const { repoRoot, origin } = localDirectory ? await repositoryAt(localDirectory, runGit) : {};
  const repo = repository === undefined ? origin : normalizeRepository(repository);
  if (!repo) throw new Error("Run from your portfolio checkout with a GitHub origin, or enter its owner/repo explicitly.");
  if (origin && !isSameRepository(repo, origin)) {
    throw new Error("The requested GitHub repository differs from this checkout's origin. Select the matching portfolio checkout.");
  }
  const normalizedPortfolio = portfolioOrigin === undefined ? undefined : normalizePortfolioOrigin(portfolioOrigin);
  const normalizedAssistant = assistantUrl === undefined ? undefined : normalizeHttpsOrigin(assistantUrl, "the assistant website");
  if (normalizedPortfolio && normalizedAssistant === normalizedPortfolio) {
    throw new Error("The assistant URL must differ from the portfolio website.");
  }

  const assistantRoot = assistantDirectory === undefined ? undefined : await resolveDirectory(assistantDirectory, "assistant checkout");
  if (assistantRoot && (assistantRoot === repoRoot || assistantRoot === localDirectory)) {
    throw new Error("Select a separate checkout for the Vercel assistant project.");
  }
  const [assistant, portfolio, rootPortfolio] = await Promise.all([
    readVercelLink(assistantRoot),
    readVercelLink(localDirectory),
    repoRoot === localDirectory ? undefined : readVercelLink(repoRoot),
  ]);
  const resolvedOrgId = selectAssistantId(assistantOrgId, assistant?.orgId, validAssistantOrgId, "team");
  const resolvedProjectId = selectAssistantId(assistantProjectId, assistant?.projectId, validAssistantProjectId, "project");
  const portfolioProjectIds = [...new Set([portfolio?.projectId, rootPortfolio?.projectId].filter(Boolean))];
  if (resolvedProjectId && portfolioProjectIds.includes(resolvedProjectId)) {
    throw new Error("The linked portfolio project and the Vercel assistant project must be separate.");
  }

  if (typeof queryGitHub !== "function") throw new Error("The GitHub CLI is required to verify the target repository.");
  const remote = await queryGitHub(["repo", "view", `github.com/${repo}`, "--json", "nameWithOwner,defaultBranchRef,isArchived"]);
  if (!validRepository(remote?.nameWithOwner) || !isSameRepository(repo, remote.nameWithOwner)) {
    throw new Error("GitHub returned a different repository. Use its current owner/repo before continuing.");
  }
  if (remote.isArchived) throw new Error("Use an active GitHub repository to install and run the assistant workflow.");
  const defaultBranch = remote.defaultBranchRef?.name;
  if (typeof defaultBranch !== "string" || !defaultBranch || defaultBranch.startsWith("-") || /[\s\p{C}]/u.test(defaultBranch)) {
    throw new Error("The GitHub repository needs a default branch. Add a README or publish the portfolio checkout first.");
  }

  const diagnostics = [];
  if (assistantRoot && !assistant) diagnostics.push("The assistant checkout has no Vercel link. Use the assistant project and team IDs from Vercel.");
  if (repoRoot && !origin) diagnostics.push("This checkout has no GitHub origin. Link it to the verified repository before publishing the workflow.");
  const detectedPortfolio = !normalizedPortfolio && normalizedAssistant ? await detectPortfolioOrigin(normalizedAssistant, fetchSetup) : undefined;
  if (!normalizedPortfolio && normalizedAssistant && !detectedPortfolio) {
    diagnostics.push("The portfolio website could not be detected from the assistant's public setup page. Enter the portfolio URL directly.");
  }
  return {
    repository: remote.nameWithOwner,
    defaultBranch,
    repoRoot,
    originRepository: origin,
    portfolioOrigin: normalizedPortfolio ?? detectedPortfolio,
    portfolioOriginSource: normalizedPortfolio ? "explicit" : detectedPortfolio ? "assistant" : undefined,
    assistantUrl: normalizedAssistant,
    assistantOrgId: resolvedOrgId,
    assistantProjectId: resolvedProjectId,
    portfolioProjectId: portfolioProjectIds[0],
    portfolioProjectIds,
    diagnostics,
  };
}
