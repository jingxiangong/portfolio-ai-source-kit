import { isIP } from "node:net";
import { createHash } from "node:crypto";

export function hostedPortfolioOrigin(value: string | undefined): string {
  const input = value?.trim() ?? "";
  if (!/^https:\/\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\.)+[a-z]{2,63}\/?$/iu.test(input)) {
    throw new Error("Set PORTFOLIO_SITE_ORIGIN to a public HTTPS domain with no path, port, query, or fragment");
  }
  const url = new URL(input);
  if (isIP(url.hostname)) throw new Error("PORTFOLIO_SITE_ORIGIN must be a public HTTPS domain");
  return url.origin;
}

function pathList(value: string | undefined) {
  return (value ?? "").split(/[,\n]/u).map(path => path.trim()).filter(Boolean);
}

export function hostedSourceSelection(env: Record<string, string | undefined>) {
  const manifest = env.PORTFOLIO_KNOWLEDGE_CONFIG?.trim();
  const paths = pathList(env.PORTFOLIO_SOURCE_PATHS);
  if ((manifest && paths.length) || new Set(paths).size !== paths.length) {
    throw new Error("Choose a knowledge manifest or a list of unique approved paths");
  }
  const excludePaths = [...new Set(pathList(env.PORTFOLIO_SOURCE_EXCLUDE_PATHS).map(path => {
    if (path.length > 240 || !/^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*\/?)?$/u.test(path)) {
      throw new Error("Set PORTFOLIO_SOURCE_EXCLUDE_PATHS to same-site path prefixes such as /drafts or /blog/archive");
    }
    return path.replace(/\/$/u, "") || "/";
  }))].sort();
  if (excludePaths.length && (manifest || paths.length)) {
    throw new Error("PORTFOLIO_SOURCE_EXCLUDE_PATHS applies to automatic discovery. Use your manual paths or manifest to choose sources explicitly");
  }

  // Preserve the selection hashes used by existing explicit-source deployments.
  const settings = manifest ? { manifest } : paths.length ? { paths: paths.slice().sort() } : { discovery: 1, excludePaths };
  return { manifest, paths, excludePaths, selection: createHash("sha256").update(JSON.stringify(settings)).digest("hex") };
}

export function hostedPathExcluded(path: string, excludePaths: readonly string[]): boolean {
  const pathname = path.split(/[?#]/u, 1)[0].replace(/\/$/u, "") || "/";
  return excludePaths.some(prefix => pathname === prefix || (prefix !== "/" && pathname.startsWith(prefix + "/")));
}
