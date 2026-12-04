import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";

const template = readFileSync(new URL("../../examples/deploy-portfolio-ai-advanced.yml", import.meta.url), "utf8");
const mock = readFileSync(new URL("../fixtures/mock-advanced-workflow.sh", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const bash = process.env.PORTFOLIO_TEST_BASH ?? (process.platform === "win32"
  ? join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "bin", "bash.exe") : "bash");
const system = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
  !/^(?:PORTFOLIO_|QWEN_|SUPABASE_|OPENAI_|AI_GATEWAY_|VERCEL(?:_|$)|BASH_ENV$|ENV$|NODE_OPTIONS$|GITHUB_)/iu.test(name)));
const pin = "6d941eac2537c98af99b746cb19597b54be31f0c";
const origin = "https://portfolio.fixture.example/";
const candidate = "https://portfolio-ai-candidate.vercel.app";
const deployToken = "vercel-fixture-token";
const projectId = "prj_AssistantFixture";
const deploymentId = "dpl_StagedFixture";
const stagedDeployment = { id: deploymentId, url: new URL(candidate).hostname, projectId, readyState: "READY", target: "production" };
const promotedProject = {
  id: projectId,
  lastAliasRequest: { type: "promote", toDeploymentId: deploymentId, jobStatus: "succeeded" },
  targets: { production: { id: deploymentId } },
};
const quota = {
  PORTFOLIO_AI_QUOTA_SUPABASE_URL: "https://quota-fixture.supabase.co",
  PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY: "sb_secret_quota_fixture",
  PORTFOLIO_AI_QUOTA_PER_MINUTE: "4",
  PORTFOLIO_AI_QUOTA_PER_DAY: "100",
  PORTFOLIO_AI_DAILY_BUDGET_USD: "0.55",
  PORTFOLIO_AI_INPUT_USD_PER_MILLION: "0.2",
  PORTFOLIO_AI_OUTPUT_USD_PER_MILLION: "0.4",
};
const logging = {
  PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_URL: "https://logging-fixture.supabase.co",
  PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_SECRET_KEY: "sb_secret_logging_fixture",
};
const qwen = {
  QWEN_API_KEY: "qwen-fixture-key",
  QWEN_BASE_URL: "https://qwen.fixture.example/compatible-mode/v1",
  QWEN_MODEL: "qwen-fixture-model",
  QWEN_ENABLE_THINKING: "false",
  QWEN_JSON_MODE: "object",
};
const providerCredentials = ["QWEN_API_KEY", "OPENAI_API_KEY", "AI_GATEWAY_API_KEY"];
const emptyConfiguration = {
  ...Object.fromEntries([...Object.keys(quota), ...Object.keys(logging), ...Object.keys(qwen), ...providerCredentials]
    .map(key => [key, ""])),
  VERCEL_TOKEN: deployToken,
  VERCEL_ORG_ID: "team_fixture",
  VERCEL_PROJECT_ID: projectId,
  PORTFOLIO_VERCEL_PROJECT_ID: "prj_PortfolioFixture",
  PORTFOLIO_SITE_ORIGIN: origin,
  PORTFOLIO_RETRIEVAL_MODE: "keyword",
  PORTFOLIO_SOURCE_PATHS: "",
  PORTFOLIO_SOURCE_EXCLUDE_PATHS: "",
  PORTFOLIO_HOSTED_MODEL: "0",
  PORTFOLIO_HOSTED_QUESTION_LOG: "0",
  PORTFOLIO_AI_TIMING: "0",
  PORTFOLIO_AI_MODEL: "",
  PORTFOLIO_AI_PROVIDER: "",
  ASSISTANT_VERCEL_AUTOMATION_BYPASS_SECRET: "",
  DEPLOYMENT_URL: candidate,
  MOCK_DEPLOY_URL: candidate,
  MOCK_STAGED_DEPLOYMENT: JSON.stringify(stagedDeployment),
  MOCK_PROMOTION_STATUS: JSON.stringify(promotedProject),
  GITHUB_OUTPUT: "step-output",
  GITHUB_STEP_SUMMARY: "step-summary",
};

function shellStep(name: string) {
  const lines = template.split(/\r?\n/u);
  const start = lines.indexOf(`      - name: ${name}`);
  assert.ok(start >= 0, `Workflow step ${name} must exist`);
  const end = lines.findIndex((line, i) => i > start && line.startsWith("      - name: "));
  const step = lines.slice(start, end === -1 ? undefined : end);
  const index = step.findIndex(line => line.startsWith("        run: "));
  assert.ok(index >= 0, `Workflow step ${name} must have a shell command`);
  const run = step[index].slice("        run: ".length);
  return run === "|" ? step.slice(index + 1).map(line => line.slice(10)).join("\n") : run;
}

function fixture(t: TestContext, config: NodeJS.ProcessEnv = {}) {
  const directory = mkdtempSync(join(tmpdir(), "portfolio-ai-workflow-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  function read(name: string) {
    const file = join(directory, name);
    return existsSync(file) ? readFileSync(file, "utf8") : "";
  }
  function run(name: string, overrides: NodeJS.ProcessEnv = {}) {
    const child = spawnSync(bash, ["--noprofile", "--norc", "-eo", "pipefail", "-c", mock + "\n" + shellStep(name)], {
      cwd: directory,
      encoding: "utf8",
      timeout: 30_000,
      env: { ...system, ...emptyConfiguration, ...config, ...overrides },
    });
    if (child.error) throw child.error;
    return { status: child.status, output: child.stdout + child.stderr };
  }
  function pairs(kind: "--env" | "--build-env") {
    const values = read(`cli-${kind}`).split("\0").slice(0, -1);
    const entries = [];
    for (let i = 0; i < values.length; i += 2) entries.push([values[i], values[i + 1]]);
    assert.equal(new Set(entries.map(([key]) => key)).size, entries.length, "Vercel must receive a single value per environment key");
    return Object.fromEntries(entries);
  }
  return { read, run, pairs };
}

const deploy = "Deploy staged production candidate";
const smoke = "Check staged assistant";
const promote = "Promote verified refresh";

test("Advanced workflow pins checkout and CLI and gates repository promotion events", t => {
  assert.match(template, /types: \[vercel\.deployment\.promoted\]/u);
  assert.match(template, /github\.ref == format\('refs\/heads\/\{0\}', github\.event\.repository\.default_branch\)/u);
  assert.match(template, /vars\.PORTFOLIO_VERCEL_PROJECT_ID != '' &&/u);
  assert.match(template, /vars\.PORTFOLIO_VERCEL_PROJECT_ID != vars\.ASSISTANT_VERCEL_PROJECT_ID &&/u);
  assert.match(template, /github\.event\.client_payload\.project\.id == vars\.PORTFOLIO_VERCEL_PROJECT_ID &&/u);
  assert.match(template, /github\.event\.client_payload\.environment == 'production'/u);
  assert.match(template, /if: success\(\) && github\.event_name == 'repository_dispatch' && vars\.PORTFOLIO_AI_AUTO_PROMOTE == '1'/u);
  assert.ok(template.indexOf(`- name: ${promote}`) > template.indexOf(`- name: ${smoke}`));
  assert.match(template, /repository: vincentlow02\/portfolio-ai-source-kit/u);
  assert.match(template, /ref: \$\{\{ steps\.source\.outputs\.revision \}\}/u);
  assert.match(template, /persist-credentials: false/u);
  assert.match(template, /git -C source-kit archive "\$SOURCE_REVISION"/u);
  assert.match(template, /vercel@68\.0\.0/u);
  assert.ok(template.includes(`vars.PORTFOLIO_AI_SOURCE_REVISION || '${pin}'`));
  const job = fixture(t);
  const validate = "Validate source revision";
  for (const revision of ["main", "v1.0.0", pin.slice(0, 10)]) {
    const result = job.run(validate, { SOURCE_REVISION: revision });
    assert.notEqual(result.status, 0);
    assert.match(result.output, /verified full commit SHA/u);
    assert.equal(job.read("step-output"), "");
  }
  const full = job.run(validate, { SOURCE_REVISION: pin });
  assert.equal(full.status, 0, full.output);
  assert.equal(job.read("step-output").trim(), `revision=${pin}`);
});

test("Advanced stages an excerpt-only candidate with a public-only build environment", t => {
  const job = fixture(t, { ...quota, ...logging, ...qwen, OPENAI_API_KEY: "unused-openai-fixture", AI_GATEWAY_API_KEY: "unused-gateway-fixture" });
  const staged = job.run(deploy);
  assert.equal(staged.status, 0, staged.output);
  assert.match(template, /vars\.PORTFOLIO_RETRIEVAL_MODE \|\| 'keyword'/u);
  const publicValues = { PORTFOLIO_SITE_ORIGIN: origin, PORTFOLIO_RETRIEVAL_MODE: "keyword" };
  assert.deepEqual(job.pairs("--build-env"), publicValues);
  assert.deepEqual(job.pairs("--env"), { ...publicValues, PORTFOLIO_HOSTED_MODEL: "0", PORTFOLIO_HOSTED_QUESTION_LOG: "0", PORTFOLIO_AI_TIMING: "0" });
  assert.deepEqual(job.read("cli-arguments").split("\0").slice(0, 5), ["deploy", "--yes", "--prod", "--skip-domain", "--archive=tgz"]);
  assert.equal(job.read("step-output").trim(), `url=${candidate}`);
  assert.match(job.read("step-summary"), /Staged assistant:/u);
});

test("Advanced model-only configuration passes exactly the selected provider and model", async t => {
  for (const [provider, credentials] of Object.entries({
    qwen,
    openai: { OPENAI_API_KEY: "openai-fixture-key", PORTFOLIO_AI_MODEL: "openai-fixture-model" },
    gateway: { AI_GATEWAY_API_KEY: "gateway-fixture-key", PORTFOLIO_AI_MODEL: "vendor/gateway-fixture-model" },
  })) {
    await t.test(provider, t => {
      const job = fixture(t, { QWEN_API_KEY: "unused-qwen-fixture", OPENAI_API_KEY: "unused-openai-fixture", AI_GATEWAY_API_KEY: "unused-gateway-fixture",
        ...quota, ...credentials, PORTFOLIO_HOSTED_MODEL: "1", PORTFOLIO_AI_PROVIDER: provider,
        PORTFOLIO_RETRIEVAL_MODE: "hybrid", PORTFOLIO_SOURCE_EXCLUDE_PATHS: "/drafts,/members" });
      const staged = job.run(deploy);
      assert.equal(staged.status, 0, staged.output);
      assert.deepEqual(job.pairs("--build-env"), {
        PORTFOLIO_SITE_ORIGIN: origin, PORTFOLIO_RETRIEVAL_MODE: "hybrid", PORTFOLIO_SOURCE_EXCLUDE_PATHS: "/drafts,/members",
      });
      assert.deepEqual(job.pairs("--env"), {
        ...job.pairs("--build-env"), ...credentials, ...quota, PORTFOLIO_AI_PROVIDER: provider,
        PORTFOLIO_HOSTED_MODEL: "1", PORTFOLIO_HOSTED_QUESTION_LOG: "0", PORTFOLIO_AI_TIMING: "0",
      });
      const providerKey = Object.entries(credentials).find(([key]) => providerCredentials.includes(key))?.[1];
      assert.ok(providerKey);
      for (const secret of [deployToken, quota.PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY, providerKey]) {
        assert.ok(!(staged.output + job.read("step-output") + job.read("step-summary")).includes(secret));
        assert.ok(!job.read("cli-arguments").includes(secret), "Credential values must stay out of command arguments");
      }
      assert.equal(job.read("cli-token").trim(), deployToken);
    });
  }
});

test("Advanced logging is independent and deployment repeats preserve shared or separate database wiring", async t => {
  for (const [mode, configuration, expected] of [
    ["logging-only", logging, logging],
    ["combined with separate databases", { ...quota, ...qwen, ...logging }, logging],
    ["combined with a shared database", { ...quota, ...qwen }, {
      PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_URL: quota.PORTFOLIO_AI_QUOTA_SUPABASE_URL,
      PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_SECRET_KEY: quota.PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY,
    }],
  ] as const) {
    await t.test(mode, t => {
      const config = { ...configuration, PORTFOLIO_HOSTED_QUESTION_LOG: "1", PORTFOLIO_AI_PROVIDER: "qwen",
        PORTFOLIO_HOSTED_MODEL: mode === "logging-only" ? "0" : "1" };
      const first = fixture(t, config);
      const refresh = fixture(t, { ...config, MOCK_DEPLOY_URL: "https://portfolio-ai-refresh.vercel.app" });
      const firstResult = first.run(deploy);
      const refreshResult = refresh.run(deploy);
      assert.equal(firstResult.status, 0, firstResult.output);
      assert.equal(refreshResult.status, 0, refreshResult.output);
      assert.notEqual(first.read("step-output"), refresh.read("step-output"));
      assert.deepEqual(refresh.pairs("--env"), first.pairs("--env"));
      assert.deepEqual(refresh.pairs("--build-env"), first.pairs("--build-env"));
      assert.deepEqual(Object.fromEntries(Object.entries(first.pairs("--env")).filter(([key]) => key in logging)), expected);
      assert.equal(first.pairs("--env").PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY,
        mode === "logging-only" ? undefined : quota.PORTFOLIO_AI_QUOTA_SUPABASE_SECRET_KEY);
      assert.ok(!Object.keys(first.pairs("--build-env")).some(key => key in quota || key in logging));
    });
  }
});

test("Invalid Advanced configuration prevents the CLI from deploying", async t => {
  for (const [overrides, expectedError] of [
    [{ VERCEL_TOKEN: "" }, "VERCEL_TOKEN"],
    [{ VERCEL_PROJECT_ID: emptyConfiguration.PORTFOLIO_VERCEL_PROJECT_ID }, "ASSISTANT_VERCEL_PROJECT_ID"],
    [{ PORTFOLIO_SITE_ORIGIN: "https://unexpected.fixture.example/private" }, "PORTFOLIO_SITE_ORIGIN"],
    [{ PORTFOLIO_HOSTED_MODEL: "1", PORTFOLIO_AI_PROVIDER: "openai" }, "OPENAI_API_KEY"],
    [{ PORTFOLIO_HOSTED_MODEL: "1", PORTFOLIO_AI_PROVIDER: "qwen", ...qwen, QWEN_API_KEY: "sk-sp-fixture-plan" }, "QWEN_API_KEY"],
    [{ PORTFOLIO_HOSTED_MODEL: "1", PORTFOLIO_AI_PROVIDER: "qwen", ...qwen }, "PORTFOLIO_AI_QUOTA_SUPABASE_URL"],
    [{ PORTFOLIO_HOSTED_MODEL: "1", PORTFOLIO_AI_PROVIDER: "qwen", ...qwen, ...quota, PORTFOLIO_AI_QUOTA_PER_DAY: "NaN" }, "PORTFOLIO_AI_QUOTA_PER_DAY"],
    [{ PORTFOLIO_HOSTED_QUESTION_LOG: "1" }, "PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_URL"],
    [{ PORTFOLIO_HOSTED_QUESTION_LOG: "1", ...logging, PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_SECRET_KEY: "public-fixture-key" }, "PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_SECRET_KEY"],
    [{ PORTFOLIO_HOSTED_MODEL: "1", PORTFOLIO_AI_PROVIDER: "qwen", ...qwen, ...quota, PORTFOLIO_HOSTED_QUESTION_LOG: "1",
      PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_URL: logging.PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_URL }, "PORTFOLIO_HOSTED_QUESTION_LOG_SUPABASE_SECRET_KEY"],
  ] as const) {
    await t.test(expectedError, t => {
      const job = fixture(t, overrides);
      const staged = job.run(deploy);
      assert.notEqual(staged.status, 0);
      assert.ok(staged.output.includes(`valid ${expectedError} `), staged.output);
      assert.equal(job.read("cli-arguments"), "");
      assert.equal(job.read("step-output"), "");
    });
  }
});

test("Failed deploys and mismatched setup pages never pass the checks preceding promotion", t => {
  for (const failure of [{ MOCK_DEPLOY_FAIL: "1" }, { MOCK_DEPLOY_URL: "https://portfolio.fixture.example" }]) {
    const job = fixture(t, failure);
    const staged = job.run(deploy);
    assert.notEqual(staged.status, 0);
    assert.equal(job.read("step-output"), "");
    assert.ok(!job.read("cli-arguments").split("\0").includes("promote"));
  }

  const bypass = "protection-bypass-fixture";
  const job = fixture(t, { ASSISTANT_VERCEL_AUTOMATION_BYPASS_SECRET: bypass });
  const healthy = `<main data-retrieval="keyword" data-model-status="off">
    Your assistant is ready to try <a href="${origin.slice(0, -1)}">Portfolio</a></main>`;
  const legacy = `Your assistant is ready <a href="${origin.slice(0, -1)}">Portfolio</a>
    <dt>Retrieval</dt><dd>Keyword</dd><dt>Model</dt><dd>Off</dd>`;
  assert.notEqual(job.run(smoke, { MOCK_SETUP_FAIL: "1" }).status, 0);
  for (const mismatch of [healthy.replace(origin.slice(0, -1), "https://elsewhere.fixture.example"),
    healthy.replace('"keyword"', '"hybrid"'), healthy.replace('"off"', '"not-configured"'),
    healthy.replace('data-model-status="off"', "") + legacy]) {
    const checked = job.run(smoke, { MOCK_SETUP_PAGE: mismatch });
    assert.notEqual(checked.status, 0);
    assert.match(checked.output, /did not report the expected site, retrieval mode and model configuration/u);
    assert.equal(job.read("step-summary"), "");
  }
  const checked = job.run(smoke, { MOCK_SETUP_PAGE: healthy });
  assert.equal(checked.status, 0, checked.output);
  assert.equal(job.read("curl-headers").trim(), `x-vercel-protection-bypass: ${bypass}`);
  assert.ok(!(job.read("curl-arguments") + checked.output + job.read("step-summary")).includes(bypass));
  assert.match(job.read("step-summary"), /passed its configuration check/u);
  const legacyChecked = job.run(smoke, { MOCK_SETUP_PAGE: legacy });
  assert.equal(legacyChecked.status, 0, legacyChecked.output);
});

test("Automatic Promote uses the deployment token and waits for the confirmed production target", async t => {
  const team = emptyConfiguration.VERCEL_ORG_ID;
  const project = `/v9/projects/${projectId}?rollbackInfo=true&teamId=${team}`;
  for (const [label, lastAliasRequest] of [
    ["an earlier promotion failed", { type: "promote", toDeploymentId: "dpl_Previous", jobStatus: "failed" }],
    ["production still points at the old deployment", promotedProject.lastAliasRequest],
  ] as const) {
    await t.test(label, t => {
      const job = fixture(t, { MOCK_FIRST_PROMOTION_STATUS: JSON.stringify({
        ...promotedProject,
        lastAliasRequest,
        targets: { production: { id: "dpl_Previous" } },
      }) });
      const promoted = job.run(promote);
      assert.equal(promoted.status, 0, promoted.output);
      assert.deepEqual(job.read("cli-arguments").split("\0").slice(0, -1), [
        "api", `/v13/deployments/${stagedDeployment.url}?teamId=${team}`, "--raw",
        "api", `/v10/projects/${projectId}/promote/${deploymentId}?teamId=${team}`, "--method", "POST", "--silent",
        "api", project, "--raw",
        "api", project, "--raw",
      ]);
      assert.equal(job.read("cli-token").trim(), deployToken);
      assert.ok(!promoted.output.includes(deployToken));
      assert.match(job.read("step-summary"), /Promoted verified refresh:/u);
    });
  }
});

test("Automatic Promote rejects a deployment that does not match the verified stage", async t => {
  for (const overrides of [
    { projectId: "prj_OtherProject" },
    { url: "other-assistant.vercel.app" },
    { target: "preview" },
    { readyState: "ERROR" },
  ]) {
    await t.test(JSON.stringify(overrides), t => {
      const job = fixture(t, { MOCK_STAGED_DEPLOYMENT: JSON.stringify({ ...stagedDeployment, ...overrides }) });
      const rejected = job.run(promote);
      assert.notEqual(rejected.status, 0);
      assert.match(rejected.output, /did not return the ready staged deployment/u);
      assert.ok(!job.read("cli-arguments").includes("/promote/"));
      assert.equal(job.read("step-summary"), "");
    });
  }
});

test("Automatic Promote fails when Vercel rejects the request or reports promotion failure", t => {
  for (const overrides of [
    { MOCK_PROMOTION_FAIL: "1" },
    { MOCK_PROMOTION_STATUS: JSON.stringify({
      ...promotedProject,
      lastAliasRequest: { ...promotedProject.lastAliasRequest, jobStatus: "failed" },
    }) },
  ]) {
    const job = fixture(t, overrides);
    assert.notEqual(job.run(promote).status, 0);
    assert.equal(job.read("step-summary"), "");
  }
});
