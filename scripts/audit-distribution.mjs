import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Audit every tracked file. Do not print matching contents or potential secrets.
const files = execFileSync("git", ["ls-files", "-z"], {encoding:"utf8"}).split("\0").filter(Boolean);
const widgetIcon = /^components\/portfolio-chat\/widget\/icons\/(sparkles|reset|close|suggestion|send|followup|quote|remove|select)\.svg$/u;
for (const file of files) {
  if (/(?:^|\/)(?:\.env(?!\.example$)[^/]*|node_modules|\.next|\.portfolio-knowledge|\.vercel|coverage|exports|private)(?:\/|$)|\.(?:log|tsbuildinfo)$/iu.test(file) ||
      (!widgetIcon.test(file) && /\.(?:png|jpe?g|webp|gif|svg|mp[34]|mov|woff2?|ttf|pdf|docx?)$/iu.test(file))) throw new Error(`Excluded file category: ${file}`);
  const data = readFileSync(file);
  if (data.includes(0)) throw new Error(`Unexpected binary file: ${file}`);
  const text = data.toString("utf8");
  if (/(?:[a-z]:[\\/]+Users[\\/]|\/(?:Users|home)\/[A-Za-z0-9_.-]{2,}\/)/iu.test(text)) throw new Error(`Personal machine path: ${file}`);
  if (/(?:sk-[A-Za-z0-9_-]{30,}|sb_secret_[A-Za-z0-9_-]{30,}|gh[pousr]_[A-Za-z0-9_]{30,}|github_pat_[A-Za-z0-9_]{30,}|(?:AKIA|ASIA)[A-Z0-9]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/u.test(text)) throw new Error(`Possible secret: ${file}`);
}
console.log(`Audited ${files.length} tracked source files: no excluded media, local machine paths or candidate credentials.`);
