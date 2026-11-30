import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { hostedPathExcluded, hostedPortfolioOrigin, hostedSourceSelection } from "../../lib/knowledge/hosted-origin";
import { parseRobotsPolicy } from "../../scripts/portfolio-knowledge/robots-policy";

test("Hosted accepts a normalized site URL while keeping explicit and automatic source selection distinct", () => {
  const origin = "https://orbit.fixture.example";
  assert.equal(hostedPortfolioOrigin(" HTTPS://Orbit.Fixture.Example/ "), origin);
  for (const suffix of ["//", "/blog", "/blog/..", ":443", "?lang=en", "#main"]) {
    assert.throws(() => hostedPortfolioOrigin(origin + suffix), /public HTTPS domain/u);
  }
  assert.throws(() => hostedPortfolioOrigin("https://identity@orbit.fixture.example"), /public HTTPS domain/u);
  const manual = hostedSourceSelection({ PORTFOLIO_SOURCE_PATHS: "/work,/" });
  assert.equal(manual.selection, hostedSourceSelection({ PORTFOLIO_SOURCE_PATHS: "/\n/work" }).selection);
  assert.notEqual(manual.selection, hostedSourceSelection({}).selection);
  const excluded = hostedSourceSelection({ PORTFOLIO_SOURCE_EXCLUDE_PATHS: "/, /drafts/\n/drafts" });
  assert.deepEqual(excluded.excludePaths, ["/", "/drafts"]);
  for (const path of ["/?lang=en", "/drafts", "/drafts/orbit"]) assert.ok(hostedPathExcluded(path, excluded.excludePaths));
  for (const path of ["/blog", "/drafts-archive"]) assert.ok(!hostedPathExcluded(path, excluded.excludePaths));
  assert.throws(() => hostedSourceSelection({ PORTFOLIO_SOURCE_PATHS: "/", PORTFOLIO_SOURCE_EXCLUDE_PATHS: "/drafts" }), /automatic discovery/u);
});

test("robots rules merge crawler groups and handle wildcards, precedence, query and percent encoding", () => {
  const rules = parseRobotsPolicy(`Disallow: /
User-agent: *
Disallow: /ignored

User-agent: OtherBot
User-agent: portfolioai
Disallow: /photo*/private
Allow: /photos/private/tour
Disallow: /draft
Allow: /draft
Sitemap: https://orbit.fixture.example/posts.xml # note
Disallow: /blog?lang=ja$

User-agent: PortfolioAI
Disallow: /%73ecret
Disallow: /settings$`);
  for (const path of ["/photography/private/extra", "/photo/privateers/tour", "/blog?lang=ja", "/secret", "/settings"]) assert.ok(!rules.allows(path), path);
  for (const path of ["/photos/private/tour", "/draft", "/blog?lang=en", "/settings/account", "/ignored"]) assert.ok(rules.allows(path), path);
  assert.deepEqual(rules.sitemaps, ["https://orbit.fixture.example/posts.xml"]);
  assert.ok(!parseRobotsPolicy("User-agent: *\nDisallow: /draft").allows("/draft"));
});

test("one URL publishes a fresh keyword snapshot on each release and keeps the previous result on failure", { timeout: 120_000 }, async t => {
  const workdir = await mkdtemp(join(tmpdir(), "portfolio-onboarding-"));
  t.after(() => rm(workdir, { recursive: true, force: true }));
  const publisher = fileURLToPath(new URL("../../scripts/portfolio-knowledge/publish-hosted.mts", import.meta.url));
  const mock = fileURLToPath(new URL("../fixtures/mock-hosted-sources.cjs", import.meta.url));
  const captureLog = join(workdir, "requests.log");
  const snapshot = join(workdir, ".portfolio-knowledge", "hosted.json");
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(?:PORTFOLIO_|VERCEL(?:_|$)|NODE_OPTIONS$|TEST_HOSTED_CAPTURE_)/iu.test(key)));

  async function publish(revision: string, expectedExit: number, exclusions?: string) {
    await writeFile(captureLog, "");
    const child = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), "--require", mock, publisher], {
      cwd: workdir, windowsHide: true,
      env: {
        ...inherited, PORTFOLIO_SITE_ORIGIN: "https://orbit.fixture.example/", PORTFOLIO_SOURCE_EXCLUDE_PATHS: exclusions,
        TEST_HOSTED_CAPTURE_REVISION: revision, TEST_HOSTED_CAPTURE_LOG: captureLog,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.setEncoding("utf8").on("data", data => { output += data; });
    child.stderr.setEncoding("utf8").on("data", data => { output += data; });
    assert.equal((await once(child, "close"))[0], expectedExit, output);
    assert.doesNotMatch(output, /Private fixture|Downloading retrieval model|fixture-secret/u);
    const requests = (await readFile(captureLog, "utf8")).trim().split("\n");
    assert.equal(requests.length, new Set(requests).size, "Every resource is fetched at most once per build");
    assert.ok(requests.every(path => !["/hidden-link", "/excluded/topic", "/drafts"].includes(path)));
    return output;
  }

  await publish("initial", 0);
  const first = JSON.parse(await readFile(snapshot, "utf8"));
  assert.equal(first.origin, "https://orbit.fixture.example");
  assert.equal(first.builtAt, new Date(first.builtAt).toISOString());
  assert.deepEqual(first.corpus.pages.map((page: { url: string }) => page.url), ["/", "/blog/notes", "/lab/orbit", "/no-follow"]);
  assert.equal(first.corpus.embeddingIndex, undefined);
  await assert.rejects(stat(join(workdir, ".portfolio-knowledge", "embedding-model")), { code: "ENOENT" });

  await publish("updated", 0, "/excluded/");
  const current = await readFile(snapshot, "utf8");
  assert.doesNotMatch(current, /fixture sentinel|excluded\/topic|\/members|\/blog\/notes|weekend exhibits/u);
  assert.match(current, /traveling exhibits/u);
  const latest = JSON.parse(current);
  assert.deepEqual(latest.corpus.pages.map((page: { url: string }) => page.url), ["/", "/blog/new", "/lab/orbit", "/no-follow"]);
  assert.notEqual(latest.corpus.contentHash, first.corpus.contentHash);

  for (const revision of ["unavailable", "blocked-redirect"]) {
    const failed = await publish(revision, 1, "/excluded/");
    assert.match(failed, /could not read robots.txt/u);
    assert.equal(await readFile(snapshot, "utf8"), current);
  }
});
