export const crawlerProduct = "PortfolioAI";
export const crawlerUserAgent = `${crawlerProduct}/1.0`;

type Rule = { allow: boolean; parts: string[]; exact: boolean; specificity: number };

function normalizeOctets(path: string) {
  return path.replace(/%[\da-f]{2}/giu, octet => {
    const character = String.fromCharCode(Number.parseInt(octet.slice(1), 16));
    return /^[a-z0-9._~-]$/iu.test(character) ? character : octet.toUpperCase();
  }).replace(/[^\u0021-\u007e]/gu, character => encodeURIComponent(character.toWellFormed()));
}

function matches(path: string, { parts, exact }: Rule) {
  if (parts.length === 1) return exact ? path === parts[0] : path.startsWith(parts[0]);
  if (!path.startsWith(parts[0])) return false;

  const suffix = parts.at(-1)!;
  const end = exact ? path.length - suffix.length : path.length;
  if (exact && !path.endsWith(suffix)) return false;
  let offset = parts[0].length;
  for (let index = 1; index < parts.length - Number(exact); index++) {
    const part = parts[index];
    if (!part) continue;
    const found = path.indexOf(part, offset);
    if (found < 0) return false;
    offset = found + part.length;
  }
  return offset <= end;
}

export function parseRobotsPolicy(text: string) {
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  const sitemaps: string[] = [];
  let group: (typeof groups)[number] | undefined;
  let startedRules = false;

  for (const line of text.split(/\r\n?|\n/u)) {
    const record = /^\s*([\w-]+)\s*:\s*(\S*)\s*$/u.exec(line.split("#", 1)[0]);
    if (!record) continue;
    const [, name, value] = record;
    switch (name.toLowerCase()) {
      case "user-agent":
        if (!/^(?:\*|[a-z_-]+)$/iu.test(value)) break;
        if (!group || startedRules) {
          group = { agents: [], rules: [] };
          groups.push(group);
          startedRules = false;
        }
        group.agents.push(value.toLowerCase());
        break;
      case "allow":
      case "disallow": {
        if (!group) break;
        startedRules = true;
        if (!value.startsWith("/")) break;
        const exact = value.endsWith("$");
        const pattern = normalizeOctets(exact ? value.slice(0, -1) : value);
        group.rules.push({ allow: name.toLowerCase() === "allow", parts: pattern.split(/\*+/u), exact, specificity: pattern.length + Number(exact) });
        break;
      }
      case "sitemap":
        if (value) sitemaps.push(value);
        break;
    }
  }

  const crawler = groups.filter(({ agents }) => agents.includes(crawlerProduct.toLowerCase()));
  const rules = (crawler.length ? crawler : groups.filter(({ agents }) => agents.includes("*"))).flatMap(group => group.rules);
  return {
    sitemaps,
    allows(path: string) {
      const normalized = normalizeOctets(path);
      let best: Rule | undefined;
      for (const rule of rules) {
        if (best && (rule.specificity < best.specificity || (rule.specificity === best.specificity && best.allow))) continue;
        if (matches(normalized, rule)) best = rule;
      }
      return best?.allow ?? true;
    },
  };
}
