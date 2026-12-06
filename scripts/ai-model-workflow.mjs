import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, link, lstat, mkdir, open, readFile, realpath, rename, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { localCheckoutRoot, runLocalGit } from "./ai-model-targets.mjs";

const kitRoot = fileURLToPath(new URL("../", import.meta.url));
export const workflowFilename = "deploy-portfolio-ai-advanced.yml";
export const workflowPath = `.github/workflows/${workflowFilename}`;
const templateFile = join(kitRoot, "examples", workflowFilename);
const archivedRevision = "$Format:%H$";
const revisionField = /^([ \t]+BUNDLED_SOURCE_REVISION: ')([^'\r\n]+)(')(?=\r?$)/mu;
const fullRevision = /^[a-f0-9]{40}$/u;

// Match complete previous Kit templates so customized deployment logic is left for review.
const previousTemplateDigests = [
  // Original Advanced deployment, first Qwen quick start, and first two automated setup templates.
  "b80a5932abe464cdcf015a0b23b156e95115ee2775c54efe85d81579617d3aba",
  "9d8ac308007fdab7d40feb56a03b33f03f3a89511786bbb00d344606cc23ee7a",
  "4c73e59143df6261a06472612e3814f0fb17ec2a69dfc94f5f38abff61080948",
  "283d99f72f0783b94f732afd5ef2fc1f2a51176f1957ac3f451aea621daa9a05",
  "23bcb29780bd24c0b4f96829bd6054a63bfc4bb1287437fc044ab2f845ceff87",
  "d0a28ff46b6cb0d40abe74dc05c7083b6120080ff12a2023c3e43a2af3a74758",
  // Release archives with their verified runtime commits substituted.
  "e134362478d24dd6271f3b82730bf2b97d4e0acebd3e7d5f236de81be16a30d4",
  "6788747c5edd4db5a021a343dc993e4f42dd8da737f22f3dceaee9d4f6f51110",
  "06b19451a7698cce266551680425b3c1dbceecd0c508a96b20c5d4b6a73f528b",
];

function normalize(text) {
  return text.replaceAll("\r\n", "\n");
}

function compareWorkflow(contents, template) {
  const installed = normalize(contents);
  if (installed === normalize(template)) return "current";
  const digest = createHash("sha256").update(installed).digest("hex");
  return previousTemplateDigests.includes(digest) ? "upgradeable" : "custom";
}

export async function classifyWorkflow(contents) {
  return compareWorkflow(contents, await readWorkflowTemplate());
}

export async function readWorkflowTemplate() {
  const template = await readFile(templateFile, "utf8");
  const revision = revisionField.exec(template)?.[2] ?? "";
  if (fullRevision.test(revision)) return template;

  // The release ZIP expands the marker. For a Git checkout, use that Kit's HEAD.
  // Resolve the Kit repository separately so a ZIP inside a portfolio cannot use its HEAD.
  if (revision === archivedRevision && await localCheckoutRoot(kitRoot) === await realpath(kitRoot)) {
    const head = await runLocalGit(["rev-parse", "--verify", "HEAD^{commit}"], kitRoot);
    if (head && fullRevision.test(head)) {
      return template.replace(revisionField, (_field, prefix, _marker, suffix) => prefix + head + suffix);
    }
  }
  throw new Error("Use the Source Kit release ZIP or a Git checkout of the Kit to install its pinned workflow.");
}

async function statIfPresent(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

async function checkDirectory(path, label, create) {
  if (create) {
    try {
      await mkdir(path);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
  }
  const status = await statIfPresent(path);
  if (!status) return false;
  if (!status.isDirectory()) throw new Error(`Expected ${label} to be a regular directory in the portfolio checkout.`);
  return true;
}

async function checkoutRoot(destination) {
  const target = await realpath(resolve(destination));
  const git = await statIfPresent(join(target, ".git"));
  if (!git?.isDirectory() && !git?.isFile()) {
    throw new Error("Provide the root of your portfolio Git repository checkout.");
  }
  return target;
}

async function workflowDirectory(root, create) {
  const github = join(root, ".github");
  const workflows = join(github, "workflows");
  if (!await checkDirectory(github, ".github", create)) return;
  if (!await checkDirectory(workflows, ".github/workflows", create)) return;
  return workflows;
}

async function installedState(path, template) {
  if (!path) return "missing";
  const status = await statIfPresent(path);
  if (!status) return "missing";
  if (!status.isFile() || status.size > 128_000) return "custom";
  return compareWorkflow(await readFile(path, "utf8"), template ?? await readWorkflowTemplate());
}

export async function inspectWorkflow(destination) {
  const root = await checkoutRoot(destination);
  const directory = await workflowDirectory(root, false);
  return installedState(directory && join(directory, workflowFilename));
}

async function publishNewFile(pending, target) {
  try {
    await link(pending, target);
  } catch (error) {
    if (!["ENOSYS", "ENOTSUP", "EOPNOTSUPP", "EPERM"].includes(error.code)) throw error;
    // Some synchronized or removable drives support ordinary writes but refuse links.
    await copyFile(pending, target, constants.COPYFILE_EXCL);
  }
}

export async function syncWorkflow(destination, { upgrade = false } = {}) {
  const target = await checkoutRoot(destination);
  if (target === await realpath(kitRoot)) throw new Error("Choose your portfolio repository checkout.");

  const directory = await workflowDirectory(target, true);
  const path = join(directory, workflowFilename);
  const template = await readWorkflowTemplate();
  const state = await installedState(path, template);
  if (state === "current") return "current";
  if (state === "custom") {
    throw new Error(`A different file already exists at ${workflowPath}. Compare it with the Kit template and merge changes after review.`);
  }
  if (state === "upgradeable" && !upgrade) {
    throw new Error(`A previous Kit workflow exists at ${workflowPath}. Run the setup upgrade to replace it with the current template.`);
  }

  const pending = join(directory, `.${workflowFilename}.${randomUUID()}.tmp`);
  const pendingFile = await open(pending, "wx");
  let updateFailed = false;
  try {
    try {
      await pendingFile.writeFile(template);
    } finally {
      await pendingFile.close();
    }
    await workflowDirectory(target, false);
    const beforeReplace = await installedState(path, template);
    if (beforeReplace === "current") return "current";
    if (beforeReplace !== state) {
      throw new Error(`The file at ${workflowPath} changed during setup. Review it before retrying.`);
    }
    if (state === "missing") {
      try {
        await publishNewFile(pending, path);
        return "installed";
      } catch (error) {
        if (error.code === "EEXIST" && await installedState(path, template) === "current") return "current";
        throw error;
      }
    }
    await rename(pending, path);
    return "upgraded";
  } catch (error) {
    updateFailed = true;
    throw error;
  } finally {
    await unlink(pending).catch(error => {
      if (!updateFailed && error.code !== "ENOENT") throw error;
    });
  }
}

export async function installWorkflow(destination) {
  return (await syncWorkflow(destination)) === "installed";
}
