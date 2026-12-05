import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, isAbsolute, join, relative } from "node:path";
import { test, type TestContext } from "node:test";
import {
  discoverTargets, localCheckoutRoot, normalizePortfolioOrigin, normalizeSupabaseUrl, repositoryFromGitRemote,
  resolveSetupExecutable,
} from "../../scripts/ai-model-targets.mjs";

const queryGitHub = async (args: string[]) => {
  assert.deepEqual(args, ["repo", "view", "github.com/studio/portfolio", "--json", "nameWithOwner,defaultBranchRef,isArchived"]);
  return { nameWithOwner: "Studio/Portfolio", defaultBranchRef: { name: "release/live" }, isArchived: false };
};

async function makeFolders(t: TestContext) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "portfolio ai targets ")));
  t.after(() => rm(root, { recursive: true, force: true }));
  const local = join(root, "portfolio");
  const subdirectory = join(local, "site");
  const assistant = join(root, "assistant");
  await mkdir(subdirectory, { recursive: true });
  await mkdir(assistant);
  return { local, subdirectory, assistant };
}

function git(folder: string, ...args: string[]) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/iu.test(name)));
  execFileSync("git", args, { cwd: folder, env, stdio: "ignore", windowsHide: true });
}

async function linkVercel(folder: string, projectId: string) {
  const metadata = join(folder, ".vercel");
  await mkdir(metadata);
  await writeFile(join(metadata, "project.json"), JSON.stringify({ projectId, orgId: "team_Studio", exampleKey: "private-fixture-marker" }));
}

test("setup executables resolve only through fully qualified PATH entries", async t => {
  const { local, assistant } = await makeFolders(t);
  const windows = process.platform === "win32";
  const pathName = windows ? "Path" : "PATH";
  const name = "portfolio-fixture-executable";
  const filename = windows ? name + ".exe" : name;
  const file = join(assistant, filename);
  await mkdir(join(local, filename));
  await writeFile(file, "Fixture for path validation only", { mode: 0o755 });

  const relativeDirectory = relative(process.cwd(), assistant);
  if (!isAbsolute(relativeDirectory)) {
    assert.equal(await resolveSetupExecutable(name, { [pathName]: relativeDirectory }), undefined);
  }
  assert.equal(await resolveSetupExecutable(name, { [pathName]: "" }), undefined);
  assert.equal(await resolveSetupExecutable(name, { [pathName]: local }), undefined);
  assert.equal(await resolveSetupExecutable(name, { [pathName]: [local, `"${assistant}"`].join(delimiter) }), file);
  if (!windows) {
    const nonExecutable = join(local, "portfolio-not-executable");
    await writeFile(nonExecutable, "Fixture for permission validation", { mode: 0o644 });
    assert.equal(await resolveSetupExecutable("portfolio-not-executable", { PATH: local }), undefined);
  }
  await assert.rejects(resolveSetupExecutable("../outside", { [pathName]: assistant }), /executable name/u);
});

test("target discovery recognizes only standard credential-free GitHub.com remotes", () => {
  for (const input of [
    "https://github.com/studio/portfolio.git",
    "git@github.com:studio/portfolio.git",
    "ssh://git@github.com:22/studio/portfolio.git",
  ]) assert.equal(repositoryFromGitRemote(input), "studio/portfolio");

  for (const input of [
    "https://github.com.example.org/studio/portfolio",
    "https://example.org/studio/portfolio",
    "https://private-fixture-marker@github.com/studio/portfolio.git",
    "https://github.com/studio/portfolio?token=private-fixture-marker",
    "https://github.com/studio/../portfolio.git",
    "https://github.com/studio/portfolio.git#main",
    "ssh://git@github.com:4321/studio/portfolio.git",
  ]) assert.equal(repositoryFromGitRemote(input), undefined);
});

test("target discovery finds the portfolio root from a subfolder and keeps Vercel projects separate", async t => {
  const { local, subdirectory, assistant } = await makeFolders(t);
  git(local, "init", "--quiet");
  assert.equal(await localCheckoutRoot(subdirectory), local);
  assert.equal(await localCheckoutRoot(assistant), undefined);
  git(local, "remote", "add", "origin", "git@github.com:studio/portfolio.git");
  await linkVercel(local, "prj_Portfolio");
  await linkVercel(assistant, "prj_Assistant");
  const targets = await discoverTargets({ cwd: subdirectory, assistantDirectory: assistant,
    portfolioOrigin: "HTTPS://Portfolio.example.com/", assistantUrl: "https://assistant.example.com/" }, { queryGitHub });
  assert.equal(targets.repoRoot, local);
  assert.equal(targets.originRepository, "studio/portfolio");
  assert.equal(targets.repository, "Studio/Portfolio");
  assert.equal(targets.defaultBranch, "release/live");
  assert.equal(targets.portfolioOrigin, "https://portfolio.example.com");
  assert.equal(targets.assistantUrl, "https://assistant.example.com");
  assert.equal(targets.assistantOrgId, "team_Studio");
  assert.equal(targets.assistantProjectId, "prj_Assistant");
  assert.equal(targets.portfolioProjectId, "prj_Portfolio");
  assert.doesNotMatch(JSON.stringify(targets), /private-fixture-marker/u);

  await assert.rejects(discoverTargets({ cwd: subdirectory, assistantProjectId: "prj_Portfolio" }, { queryGitHub }), /projects? must be separate/u);
  await assert.rejects(discoverTargets({ cwd: subdirectory, assistantDirectory: assistant, assistantOrgId: "team_Other" },
    { queryGitHub }), /conflicts with the selected checkout/u);
  await assert.rejects(discoverTargets({ cwd: subdirectory, assistantDirectory: local }, { queryGitHub }), /separate checkout/u);
});

test("conflicting repository evidence stops discovery before a GitHub call", async t => {
  const { local } = await makeFolders(t);
  git(local, "init", "--quiet");
  git(local, "remote", "add", "origin", "https://github.com/studio/portfolio");
  const failQuery = async () => { throw new Error("Unexpected GitHub call"); };
  await assert.rejects(discoverTargets({ cwd: local, repository: "studio/other" }, { queryGitHub: failQuery }), /differs from this checkout/u);
  git(local, "remote", "set-url", "--push", "origin", "https://github.com/studio/other");
  await assert.rejects(discoverTargets({ cwd: local }, { queryGitHub: failQuery }), /fetch and push URLs/u);
  git(local, "remote", "set-url", "--push", "origin", "https://private-fixture-marker@github.com/studio/portfolio");
  await assert.rejects(discoverTargets({ cwd: local }, { queryGitHub: failQuery }), error => {
    assert.match(String(error), /without embedded credentials/u);
    assert.doesNotMatch(String(error), /private-fixture-marker/u);
    return true;
  });
});

test("an explicit remote-only target verifies repository and branch without using the current checkout", async () => {
  const runGit = async () => { throw new Error("Unexpected local checkout read"); };
  const base = { repository: "studio/portfolio", assistantOrgId: "team_Studio", assistantProjectId: "prj_Assistant" };
  const result = await discoverTargets(base, { queryGitHub, runGit });
  assert.equal(result.repoRoot, undefined);
  assert.equal(result.assistantProjectId, "prj_Assistant");

  const wrongRepository = async () => ({ nameWithOwner: "Studio/Other", defaultBranchRef: { name: "main" } });
  await assert.rejects(discoverTargets(base, { queryGitHub: wrongRepository, runGit }), /different repository/u);
  const archived = async () => ({ nameWithOwner: "Studio/Portfolio", defaultBranchRef: { name: "main" }, isArchived: true });
  await assert.rejects(discoverTargets(base, { queryGitHub: archived, runGit }), /active GitHub repository/u);
  const empty = async () => ({ nameWithOwner: "Studio/Portfolio", defaultBranchRef: null });
  await assert.rejects(discoverTargets(base, { queryGitHub: empty, runGit }), /needs a default branch/u);
  await assert.rejects(discoverTargets({ ...base, portfolioOrigin: "https://same.example.com/", assistantUrl: "https://same.example.com" },
    { queryGitHub, runGit }), /must differ/u);
});

test("a linked Vercel metadata file is rejected without reading its contents", async t => {
  const { local, assistant } = await makeFolders(t);
  await linkVercel(local, "prj_Portfolio");
  try {
    await symlink(join(local, ".vercel"), join(assistant, ".vercel"), "junction");
  } catch (error) {
    if (process.platform !== "win32" || (error as NodeJS.ErrnoException).code !== "EPERM") throw error;
    t.skip("The Windows sandbox cannot create directory junctions");
    return;
  }
  await assert.rejects(discoverTargets({ repository: "studio/portfolio", assistantDirectory: assistant }, { queryGitHub }), /local \.vercel directory/u);
});

test("setup URLs accept the intended public origin and refuse credentials and extra URL parts", async () => {
  assert.equal(normalizePortfolioOrigin("https://portfolio.example.com/"), "https://portfolio.example.com");
  assert.equal(normalizeSupabaseUrl(" https://project-name.supabase.co/ "), "https://project-name.supabase.co");
  for (const input of ["http://portfolio.example.com", "https://user:password@portfolio.example.com", "https://portfolio.example.com/work",
    "https://portfolio.example.com:443", "https://portfolio.example.com/?token=private-fixture-marker"]) {
    assert.throws(() => normalizePortfolioOrigin(input), /public HTTPS address/u);
  }
  for (const input of ["https://somewhere.example.com", "https://project-name.supabase.co/rest/v1", "https://project-name.supabase.co?token=private-fixture-marker"]) {
    assert.throws(() => normalizeSupabaseUrl(input), /Supabase API URL/u);
  }
  await assert.rejects(discoverTargets({ repository: "studio/portfolio", assistantDirectory: "invalid/https://private-fixture-marker" }, { queryGitHub }), error => {
    assert.match(String(error), /existing assistant checkout folder/u);
    assert.doesNotMatch(String(error), /private-fixture-marker/u);
    return true;
  });
});

test("an explicitly selected public Vercel assistant can supply the portfolio origin", async () => {
  const targets = { repository: "studio/portfolio", assistantUrl: "https://portfolio-assistant.vercel.app/" };
  const current = `<script>const decoy = '<p class="site-line">Using 1 page from <a href="https://other.example.com">decoy</a></p>';</script>
    <h1>Your assistant is ready to try</h1>
    <p class="site-line">Using 3 pages from <a href="https://portfolio.example.com">portfolio.example.com</a></p>`;
  const older = `<h1>Your assistant is ready</h1><a href="https://portfolio.example.com/">Portfolio</a>
    <dl><dt>Retrieval</dt><dd>Keyword</dd><dt>Model</dt><dd>Off</dd></dl>`;
  for (const html of [current, older]) {
    const fetchSetup = async (url: string, init: RequestInit) => {
      assert.equal(url, "https://portfolio-assistant.vercel.app/setup");
      assert.equal(init.method, "GET");
      assert.equal(init.redirect, "error");
      assert.equal(init.credentials, "omit");
      assert.equal(init.referrerPolicy, "no-referrer");
      assert.ok(init.signal instanceof AbortSignal);
      assert.deepEqual(init.headers, { accept: "text/html" });
      return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
    };
    const result = await discoverTargets(targets, { queryGitHub, fetchSetup });
    assert.equal(result.portfolioOrigin, "https://portfolio.example.com");
    assert.equal(result.portfolioOriginSource, "assistant");
    assert.deepEqual(result.diagnostics, []);
  }
});

test("origin discovery declines custom domains, ambiguous pages, protection, and oversized bodies", async () => {
  const targets = { repository: "studio/portfolio", assistantUrl: "https://portfolio-assistant.vercel.app" };
  let requests = 0;
  const recordRequest = async () => { requests++; return new Response(); };
  const custom = await discoverTargets({ ...targets, assistantUrl: "https://assistant.example.com" }, { queryGitHub, fetchSetup: recordRequest });
  const provided = await discoverTargets({ ...targets, portfolioOrigin: "https://portfolio.example.com" }, { queryGitHub, fetchSetup: recordRequest });
  assert.equal(requests, 0);
  assert.equal(custom.portfolioOrigin, undefined);
  assert.equal(provided.portfolioOriginSource, "explicit");
  const html = (body: string, init?: ResponseInit) => new Response(body, { headers: { "content-type": "text/html" }, ...init });
  const ambiguous = `Your assistant is ready <dt>Retrieval</dt> <dt>Model</dt>
    <a href="https://portfolio.example.com">Portfolio</a><a href="https://other.example.com">Another site</a>`;

  for (const response of [html(ambiguous), html("Sign in to Vercel", { status: 401 }), html("moved", { status: 302 }),
    html("a".repeat(128 * 1024 + 1)), html("website without setup markers <a href=\"https://portfolio.example.com\">portfolio</a>")]) {
    const result = await discoverTargets(targets, { queryGitHub, fetchSetup: async () => response });
    assert.equal(result.portfolioOrigin, undefined);
    assert.match(result.diagnostics.join("\n"), /Enter the portfolio URL directly/u);
  }
});
