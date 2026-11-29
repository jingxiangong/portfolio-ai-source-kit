import { isIP } from "node:net";
import { createHash } from "node:crypto";

export function hostedPortfolioOrigin(value: string | undefined): string {
  let url: URL;
  try { url = new URL(value?.trim() ?? ""); } catch { throw new Error("Set PORTFOLIO_SITE_ORIGIN to the public HTTPS origin of your portfolio"); }
  if (url.protocol !== "https:" || url.port || url.origin !== value?.trim() ||
      isIP(url.hostname) || !/^(?:[a-z0-9]+(?:-[a-z0-9]+)*\.)+[a-z]{2,63}$/u.test(url.hostname)) {
    throw new Error("PORTFOLIO_SITE_ORIGIN must be a public HTTPS domain with no path, port, or trailing slash");
  }
  return url.origin;
}

export function hostedSourceSelection(env: Record<string, string | undefined>) {
  const manifest = env.PORTFOLIO_KNOWLEDGE_CONFIG?.trim();
  const paths = (env.PORTFOLIO_SOURCE_PATHS ?? "").split(/[,\n]/u).map(path => path.trim()).filter(Boolean);
  if ((manifest && paths.length) || (!manifest && (!paths.length || new Set(paths).size !== paths.length))) {
    throw new Error("Choose a knowledge manifest or a list of unique approved paths");
  }
  const settings = manifest ? { manifest } : { paths: paths.slice().sort() };
  return { manifest, paths, selection: createHash("sha256").update(JSON.stringify(settings)).digest("hex") };
}
